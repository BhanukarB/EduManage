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

function AssessmentTimerChip({
  expiresAt,
  clockOffsetMs,
  onExpire,
}: {
  expiresAt: string;
  clockOffsetMs: number;
  onExpire: () => void;
}): ReactElement {
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, Date.parse(expiresAt) - (Date.now() + clockOffsetMs)),
  );
  const autoSubmittedRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    const expiresMs = Date.parse(expiresAt);
    const id = setInterval(() => {
      const rem = Math.max(0, expiresMs - (Date.now() + clockOffsetMs));
      setRemainingMs(rem);
      if (rem === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        onExpireRef.current();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, clockOffsetMs]);

  return (
    <Chip
      icon={<TimerOutlined />}
      color={remainingMs < 60_000 ? "error" : "primary"}
      label={formatRemaining(remainingMs)}
    />
  );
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
  const [viewAll, setViewAll] = useState(false);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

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
          setClockOffsetMs(Date.parse(started.serverTime) - Date.now());
          const initialSel: Record<string, string[]> = {};
          const initialTxt: Record<string, string> = {};
          for (const a of started.savedAnswers) {
            if (a.selectedOptions) initialSel[a.assessmentQuestionId] = a.selectedOptions;
            if (a.answerText !== null) initialTxt[a.assessmentQuestionId] = a.answerText;
          }
          setSelections(initialSel);
          setTextAnswers(initialTxt);
          setAttempt(started);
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
  const answeredCount = attempt.questions.filter(
    (q) => (selections[q.id]?.length ?? 0) > 0 || Boolean(textAnswers[q.id]?.trim()),
  ).length;
  const visibleQuestions = viewAll ? attempt.questions : activeQ ? [activeQ] : [];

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
              {viewAll
                ? `${attempt.questions.length} questions`
                : `Question ${currentIdx + 1} of ${attempt.questions.length}`}{" "}
              • {answeredCount} answered • Total {attempt.totalMarks} marks
              {saveStatus ? ` • ${saveStatus}` : ""}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            {attempt.expiresAt && (
              <AssessmentTimerChip
                expiresAt={attempt.expiresAt}
                clockOffsetMs={clockOffsetMs}
                onExpire={() => void handleSubmit()}
              />
            )}
            <Button
              variant="outlined"
              size="small"
              onClick={() => setViewAll((prev) => !prev)}
            >
              {viewAll ? "One at a time" : "View all"}
            </Button>
            <Button
              variant="contained"
              color="success"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
            >
              {submitting ? "Submitting..." : "Submit Test"}
            </Button>
          </Stack>
        </Paper>

        {!viewAll && (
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
                    if (activeQ) void flushAnswers([activeQ.id]);
                    setCurrentIdx(idx);
                  }}
                  sx={{ minWidth: 36 }}
                >
                  {q.sequenceNumber}
                </Button>
              );
            })}
          </Stack>
        )}

        {visibleQuestions.map((question) => {
          const qSelected = selections[question.id] ?? [];
          return (
            <Paper key={question.id} variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 2.5 }}>
              <Stack spacing={2}>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Chip size="small" label={question.questionType} color="info" variant="outlined" />
                  {question.marks !== null && (
                    <Chip size="small" label={`${question.marks} marks`} variant="outlined" />
                  )}
                </Stack>

                <Typography variant="subtitle1" fontWeight={600}>
                  {question.sequenceNumber}. {question.questionText}
                </Typography>

                {question.questionType === "mcq" && question.options && (
                  <RadioGroup
                    value={qSelected[0] ?? ""}
                    onChange={(e) => {
                      const next = [e.target.value];
                      setSelections((prev) => ({ ...prev, [question.id]: next }));
                      void saveAttemptAnswers(attempt.attemptId, [
                        { assessmentQuestionId: question.id, selectedOptions: next },
                      ]);
                    }}
                  >
                    {question.options.map((opt) => (
                      <FormControlLabel
                        key={opt.id}
                        value={opt.id}
                        control={<Radio size="small" />}
                        label={opt.text}
                      />
                    ))}
                  </RadioGroup>
                )}

                {question.questionType === "multiple-select" && question.options && (
                  <FormGroup>
                    {question.options.map((opt) => (
                      <FormControlLabel
                        key={opt.id}
                        control={
                          <Checkbox
                            size="small"
                            checked={qSelected.includes(opt.id)}
                            onChange={() => {
                              const next = qSelected.includes(opt.id)
                                ? qSelected.filter((id) => id !== opt.id)
                                : [...qSelected, opt.id];
                              setSelections((prev) => ({ ...prev, [question.id]: next }));
                              void saveAttemptAnswers(attempt.attemptId, [
                                { assessmentQuestionId: question.id, selectedOptions: next },
                              ]);
                            }}
                          />
                        }
                        label={opt.text}
                      />
                    ))}
                  </FormGroup>
                )}

                {question.questionType === "true-false" && (
                  <RadioGroup
                    row
                    value={textAnswers[question.id] ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTextAnswers((prev) => ({ ...prev, [question.id]: val }));
                      void saveAttemptAnswers(attempt.attemptId, [
                        { assessmentQuestionId: question.id, answerText: val },
                      ]);
                    }}
                  >
                    <FormControlLabel value="true" control={<Radio size="small" />} label="True" />
                    <FormControlLabel value="false" control={<Radio size="small" />} label="False" />
                  </RadioGroup>
                )}

                {!["mcq", "multiple-select", "true-false"].includes(question.questionType) && (
                  <TextField
                    label="Your answer"
                    multiline={question.questionType !== "numerical"}
                    minRows={question.questionType === "numerical" ? 1 : 3}
                    value={textAnswers[question.id] ?? ""}
                    onChange={(e) =>
                      setTextAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                    }
                    onBlur={() => void flushAnswers([question.id])}
                    fullWidth
                  />
                )}

                {!viewAll && (
                  <>
                    <Divider />
                    <Stack direction="row" justifyContent="space-between">
                      <Button
                        variant="outlined"
                        disabled={currentIdx === 0}
                        onClick={() => {
                          void flushAnswers([question.id]);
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
                          onClick={() => void flushAnswers([question.id])}
                        >
                          {saving ? "Saving..." : "Save"}
                        </Button>
                        <Button
                          variant="contained"
                          disabled={currentIdx >= attempt.questions.length - 1}
                          onClick={() => {
                            void flushAnswers([question.id]);
                            setCurrentIdx((i) => Math.min(attempt.questions.length - 1, i + 1));
                          }}
                        >
                          Next
                        </Button>
                      </Stack>
                    </Stack>
                  </>
                )}
              </Stack>
            </Paper>
          );
        })}
      </Stack>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>Submit Test?</DialogTitle>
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
