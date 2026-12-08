"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  FormGroup,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import TimerOutlined from "@mui/icons-material/TimerOutlined";
import {
  getAttemptResult,
  saveAttemptAnswers,
  startAssessmentAttempt,
  submitAssessmentAttempt,
  type AttemptResultResponse,
  type AttemptStartResponse,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function AssessmentRunnerPage({
  assessmentId,
  initialAttemptId,
}: {
  assessmentId: string;
  initialAttemptId?: string | null;
}): ReactElement {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<AttemptStartResponse | null>(null);
  const [result, setResult] = useState<AttemptResultResponse | null>(null);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  const clockOffsetRef = useRef(0);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const init = async (): Promise<void> => {
      try {
        if (initialAttemptId) {
          const res = await getAttemptResult(initialAttemptId);
          if (!cancelled) setResult(res);
        } else {
          const started = await startAssessmentAttempt(assessmentId);
          if (cancelled) return;
          clockOffsetRef.current = Date.parse(started.serverTime) - Date.now();
          const initialSel: Record<string, string[]> = {};
          const initialTxt: Record<string, string> = {};
          for (const a of started.savedAnswers) {
            if (a.selectedOptions) initialSel[a.assessmentQuestionId] = a.selectedOptions;
            if (a.answerText !== null) initialTxt[a.assessmentQuestionId] = a.answerText;
          }
          setSelections(initialSel);
          setTextAnswers(initialTxt);
          setAttempt(started);
          if (started.expiresAt) {
            setRemainingMs(Math.max(0, Date.parse(started.expiresAt) - (Date.now() + clockOffsetRef.current)));
          }
        }
      } catch (err) {
        if (!cancelled) setError(extractErrorMessage(err, "Could not load assessment."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [assessmentId, initialAttemptId]);

  const flushAnswers = useCallback(
    async (questionIds?: string[]): Promise<void> => {
      if (!attempt) return;
      const targetIds = questionIds ?? attempt.questions.map((q) => q.id);
      const payload = targetIds
        .map((qId) => ({
          assessmentQuestionId: qId,
          ...(selections[qId] ? { selectedOptions: selections[qId] } : {}),
          ...(textAnswers[qId] !== undefined ? { answerText: textAnswers[qId] } : {}),
        }))
        .filter((item) => item.selectedOptions !== undefined || item.answerText !== undefined);

      if (payload.length === 0) return;
      setSaving(true);
      try {
        await saveAttemptAnswers(attempt.attemptId, payload);
        setSaveStatus("Saved");
      } catch (err) {
        setSaveStatus(extractErrorMessage(err, "Save failed"));
      } finally {
        setSaving(false);
      }
    },
    [attempt, selections, textAnswers],
  );

  const handleSubmit = useCallback(async (): Promise<void> => {
    if (!attempt || submitting) return;
    setSubmitting(true);
    setConfirmOpen(false);
    setError(null);
    try {
      await flushAnswers();
      const res = await submitAssessmentAttempt(attempt.attemptId);
      setResult(res);
      setAttempt(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not submit assessment."));
    } finally {
      setSubmitting(false);
    }
  }, [attempt, submitting, flushAnswers]);

  useEffect(() => {
    if (!attempt?.expiresAt) return;
    const expiresMs = Date.parse(attempt.expiresAt);
    const id = setInterval(() => {
      const rem = Math.max(0, expiresMs - (Date.now() + clockOffsetRef.current));
      setRemainingMs(rem);
      if (rem === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [attempt?.expiresAt, handleSubmit]);

  if (loading) {
    return (
      <Box sx={{ maxWidth: 900, mx: "auto", p: 4, display: "flex", alignItems: "center", gap: 2 }}>
        <CircularProgress size={24} />
        <Typography>Preparing your assessment...</Typography>
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ maxWidth: 900, mx: "auto", p: 4 }}>
        <Stack spacing={2}>
          <Alert severity="error">{error}</Alert>
          <Button startIcon={<ArrowBackOutlined />} onClick={() => router.push("/my-classes")}>
            Back to My Classes
          </Button>
        </Stack>
      </Box>
    );
  }

  if (result) {
    return (
      <Box sx={{ maxWidth: 900, mx: "auto", p: { xs: 2, md: 4 } }}>
        <Stack spacing={2.5}>
          <Button
            size="small"
            startIcon={<ArrowBackOutlined />}
            onClick={() => router.push("/my-classes")}
            sx={{ alignSelf: "flex-start" }}
          >
            Back to My Classes
          </Button>

          <Paper variant="outlined" sx={{ p: 3, borderRadius: 2.5 }}>
            <Stack spacing={1.5}>
              <Typography variant="h5" fontWeight={700}>
                {result.assessmentName}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip size="small" color="primary" label={`Attempt #${result.attemptNumber}`} />
                <Chip size="small" label={result.status.replace("_", " ")} />
                <Chip size="small" variant="outlined" label={`Total: ${result.totalMarksSnapshot} marks`} />
                {result.resultsReleased && result.obtainedMarks !== null && (
                  <Chip
                    size="small"
                    color="success"
                    label={`Score: ${result.obtainedMarks} / ${result.totalMarksSnapshot}`}
                  />
                )}
              </Stack>
              {!result.resultsReleased && (
                <Alert severity="info">
                  Your submission has been recorded. Answers and scores will appear here once your teacher releases results.
                </Alert>
              )}
              {result.resultsReleased && result.pendingManualGrading && (
                <Alert severity="warning">
                  Objective questions have been graded. Subjective responses are pending manual teacher grading.
                </Alert>
              )}
            </Stack>
          </Paper>

          {result.resultsReleased && result.questions && (
            <Stack spacing={2}>
              {result.questions.map((q) => (
                <Paper key={q.id} variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
                  <Stack spacing={1}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="subtitle1" fontWeight={600}>
                        {q.sequenceNumber}. {q.questionText}
                      </Typography>
                      <Chip
                        size="small"
                        color={q.isCorrect === true ? "success" : q.isCorrect === false ? "error" : "default"}
                        label={
                          q.marksAwarded !== null
                            ? `${q.marksAwarded} / ${q.marks ?? 0}`
                            : `Pending (${q.marks ?? 0} marks)`
                        }
                      />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      Your answer:{" "}
                      {q.selectedOptions?.length && q.options
                        ? q.selectedOptions
                            .map((id) => q.options?.find((o) => o.id === id)?.text ?? id)
                            .join(", ")
                        : q.answerText || "Not answered"}
                    </Typography>
                    <Typography variant="body2" color="success.dark" fontWeight={600}>
                      Correct answer: {q.correctAnswer}
                    </Typography>
                    {q.explanation && (
                      <Typography variant="body2" color="text.secondary">
                        {q.explanation}
                      </Typography>
                    )}
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )}
        </Stack>
      </Box>
    );
  }

  if (!attempt) return <></>;
  const activeQ = attempt.questions[currentIdx];
  const selected = activeQ ? (selections[activeQ.id] ?? []) : [];

  return (
    <Box sx={{ maxWidth: 960, mx: "auto", p: { xs: 2, md: 4 } }}>
      <Stack spacing={2.5}>
        <Paper
          variant="outlined"
          sx={{
            p: 2,
            borderRadius: 2.5,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
          }}
        >
          <Box>
            <Typography variant="h6" fontWeight={700}>
              {attempt.assessmentName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Attempt #{attempt.attemptNumber} • Total {attempt.totalMarks} marks
              {saveStatus ? ` • ${saveStatus}` : ""}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.5} alignItems="center">
            {remainingMs !== null && (
              <Chip
                icon={<TimerOutlined />}
                color={remainingMs < 60_000 ? "error" : "primary"}
                label={formatRemaining(remainingMs)}
              />
            )}
            <Button
              variant="contained"
              color="success"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
            >
              {submitting ? "Submitting..." : "Submit"}
            </Button>
          </Stack>
        </Paper>

        {/* Question palette */}
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
          {attempt.questions.map((q, idx) => {
            const answered =
              (selections[q.id]?.length ?? 0) > 0 || Boolean(textAnswers[q.id]?.trim());
            return (
              <Button
                key={q.id}
                size="small"
                variant={idx === currentIdx ? "contained" : answered ? "outlined" : "text"}
                color={answered ? "success" : "primary"}
                onClick={() => {
                  void flushAnswers([activeQ.id]);
                  setCurrentIdx(idx);
                }}
                sx={{ minWidth: 36 }}
              >
                {q.sequenceNumber}
              </Button>
            );
          })}
        </Stack>

        {activeQ && (
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 2.5 }}>
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Chip size="small" label={activeQ.questionType} color="info" variant="outlined" />
                {activeQ.marks !== null && (
                  <Chip size="small" label={`${activeQ.marks} marks`} variant="outlined" />
                )}
              </Stack>

              <Typography variant="subtitle1" fontWeight={600}>
                {activeQ.sequenceNumber}. {activeQ.questionText}
              </Typography>

              {activeQ.questionType === "mcq" && activeQ.options && (
                <RadioGroup
                  value={selected[0] ?? ""}
                  onChange={(e) => {
                    const next = [e.target.value];
                    setSelections((prev) => ({ ...prev, [activeQ.id]: next }));
                    void saveAttemptAnswers(attempt.attemptId, [
                      { assessmentQuestionId: activeQ.id, selectedOptions: next },
                    ]);
                  }}
                >
                  {activeQ.options.map((opt) => (
                    <FormControlLabel
                      key={opt.id}
                      value={opt.id}
                      control={<Radio size="small" />}
                      label={opt.text}
                    />
                  ))}
                </RadioGroup>
              )}

              {activeQ.questionType === "multiple-select" && activeQ.options && (
                <FormGroup>
                  {activeQ.options.map((opt) => (
                    <FormControlLabel
                      key={opt.id}
                      control={
                        <Checkbox
                          size="small"
                          checked={selected.includes(opt.id)}
                          onChange={() => {
                            const next = selected.includes(opt.id)
                              ? selected.filter((id) => id !== opt.id)
                              : [...selected, opt.id];
                            setSelections((prev) => ({ ...prev, [activeQ.id]: next }));
                            void saveAttemptAnswers(attempt.attemptId, [
                              { assessmentQuestionId: activeQ.id, selectedOptions: next },
                            ]);
                          }}
                        />
                      }
                      label={opt.text}
                    />
                  ))}
                </FormGroup>
              )}

              {activeQ.questionType === "true-false" && (
                <RadioGroup
                  row
                  value={textAnswers[activeQ.id] ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTextAnswers((prev) => ({ ...prev, [activeQ.id]: val }));
                    void saveAttemptAnswers(attempt.attemptId, [
                      { assessmentQuestionId: activeQ.id, answerText: val },
                    ]);
                  }}
                >
                  <FormControlLabel value="true" control={<Radio size="small" />} label="True" />
                  <FormControlLabel value="false" control={<Radio size="small" />} label="False" />
                </RadioGroup>
              )}

              {!["mcq", "multiple-select", "true-false"].includes(activeQ.questionType) && (
                <TextField
                  label="Your answer"
                  multiline={activeQ.questionType !== "numerical"}
                  minRows={activeQ.questionType === "numerical" ? 1 : 3}
                  value={textAnswers[activeQ.id] ?? ""}
                  onChange={(e) =>
                    setTextAnswers((prev) => ({ ...prev, [activeQ.id]: e.target.value }))
                  }
                  onBlur={() => void flushAnswers([activeQ.id])}
                  fullWidth
                />
              )}

              <Divider />

              <Stack direction="row" justifyContent="space-between">
                <Button
                  variant="outlined"
                  disabled={currentIdx === 0}
                  onClick={() => {
                    void flushAnswers([activeQ.id]);
                    setCurrentIdx((i) => Math.max(0, i - 1));
                  }}
                >
                  Previous
                </Button>
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="outlined"
                    disabled={saving}
                    startIcon={<CheckCircleOutline />}
                    onClick={() => void flushAnswers([activeQ.id])}
                  >
                    {saving ? "Saving..." : "Save"}
                  </Button>
                  <Button
                    variant="contained"
                    disabled={currentIdx >= attempt.questions.length - 1}
                    onClick={() => {
                      void flushAnswers([activeQ.id]);
                      setCurrentIdx((i) => Math.min(attempt.questions.length - 1, i + 1));
                    }}
                  >
                    Next
                  </Button>
                </Stack>
              </Stack>
            </Stack>
          </Paper>
        )}
      </Stack>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>Submit Assessment?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Once submitted, you cannot change your answers for this attempt.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>Cancel</Button>
          <Button variant="contained" color="success" onClick={() => void handleSubmit()}>
            Confirm Submit
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
