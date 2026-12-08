"use client";

import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  FormGroup,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  TablePagination,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import QuizOutlined from "@mui/icons-material/QuizOutlined";
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined";
import {
  getStudentAssessment,
  type StudentAssessmentDetail,
  type StudentAssessmentPage,
  type StudentPracticeQuestion,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

function formatTypeLabel(type: string): string {
  switch (type) {
    case "mcq":
      return "Multiple Choice";
    case "multiple-select":
      return "Multiple Select";
    case "true-false":
      return "True / False";
    case "fill-in-the-blanks":
      return "Fill in the Blanks";
    case "short-answer":
      return "Short Answer";
    case "long-answer":
      return "Long Answer";
    case "numerical":
      return "Numerical";
    case "diagram-based":
      return "Diagram Based";
    default:
      return type;
  }
}

export function StudentPracticeTab({
  branchId,
  groupType,
  groupId,
  subjectId,
  autoOpenAssessmentId,
  onAutoOpened,
  mode = "practice",
}: {
  branchId: string;
  groupType: "sections" | "batches";
  groupId: string;
  subjectId: string;
  autoOpenAssessmentId?: string | null;
  onAutoOpened?: () => void;
  mode?: "practice" | "assessments";
}): ReactElement {
  const router = useRouter();
  const [nowMs] = useState(() => Date.now());
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [activeSet, setActiveSet] = useState<StudentAssessmentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [localSelections, setLocalSelections] = useState<Record<string, string[]>>({});
  const [localTextAnswers, setLocalTextAnswers] = useState<Record<string, string>>({});
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const sp = new URLSearchParams({
    branchId,
    groupType,
    groupId,
    subjectId,
    category: mode,
    page: String(page + 1),
    pageSize: String(rowsPerPage),
  });

  const { data: pageData, loading, error } = useApi<StudentAssessmentPage>(
    `student/assessments?${sp.toString()}`,
    { fallbackError: "Could not load practice questions." },
  );

  const openPracticeSet = useCallback(async (assessmentId: string): Promise<void> => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const detail = await getStudentAssessment(assessmentId);
      setActiveSet(detail);
      setLocalSelections({});
      setLocalTextAnswers({});
      setRevealedIds({});
    } catch (err) {
      setDetailError(extractErrorMessage(err, "Could not load practice set."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!autoOpenAssessmentId) return;
    let cancelled = false;
    getStudentAssessment(autoOpenAssessmentId)
      .then((detail) => {
        if (cancelled) return;
        if (detail.deliveryMode !== "practice") {
          const attempt = detail.latestAttempt;
          const resultQuery = attempt && attempt.status !== "in_progress" ? `?attemptId=${attempt.id}` : "";
          router.replace(`/assessments/${detail.id}/take${resultQuery}`);
          return;
        }
        setActiveSet(detail);
        setLocalSelections({});
        setLocalTextAnswers({});
        setRevealedIds({});
        onAutoOpened?.();
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailError(extractErrorMessage(err, "Could not load assessment."));
        onAutoOpened?.();
      });
    return () => {
      cancelled = true;
    };
  }, [autoOpenAssessmentId, onAutoOpened, router]);

  const toggleMultiOption = (questionId: string, optionId: string): void => {
    setLocalSelections((prev) => {
      const current = prev[questionId] ?? [];
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...prev, [questionId]: next };
    });
  };

  if (detailLoading) {
    return (
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 4 }}>
        <CircularProgress size={22} />
        <Typography variant="body2" color="text.secondary">
          Loading practice questions...
        </Typography>
      </Stack>
    );
  }

  if (activeSet) {
    return (
      <Stack spacing={2.5}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          alignItems={{ xs: "flex-start", sm: "center" }}
          justifyContent="space-between"
        >
          <Button
            size="small"
            startIcon={<ArrowBackOutlined />}
            onClick={() => setActiveSet(null)}
          >
            Back to Practice Sets
          </Button>
          {activeSet.answersReleased && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<VisibilityOutlined />}
              onClick={() => {
                const all: Record<string, boolean> = {};
                for (const q of activeSet.questions) all[q.id] = true;
                setRevealedIds(all);
              }}
            >
              Reveal All Answers
            </Button>
          )}
        </Stack>

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2.5 }}>
          <Stack spacing={1}>
            <Typography variant="h6" fontWeight={700}>
              {activeSet.assessmentName}
            </Typography>
            {activeSet.description && (
              <Typography variant="body2" color="text.secondary">
                {activeSet.description}
              </Typography>
            )}
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip size="small" label={`${activeSet.questions.length} questions`} />
              {activeSet.teacherName && (
                <Chip size="small" variant="outlined" label={`Shared by ${activeSet.teacherName}`} />
              )}
              {activeSet.publishedAt && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={new Date(activeSet.publishedAt).toLocaleDateString()}
                />
              )}
            </Stack>
          </Stack>
        </Paper>

        {!activeSet.answersReleased && (
          <Alert severity="info">Your teacher has not shared the answers yet.</Alert>
        )}

        <Stack spacing={2}>
          {activeSet.questions.map((q: StudentPracticeQuestion) => {
            const revealed = Boolean(revealedIds[q.id]) && activeSet.answersReleased;
            const selected = localSelections[q.id] ?? [];
            const correctIds = new Set(q.correctOptionIds ?? []);

            return (
              <Paper key={q.id} variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 2.5 }}>
                <Stack spacing={1.5}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                    <Chip size="small" label={formatTypeLabel(q.questionType)} color="info" variant="outlined" />
                    <Typography variant="caption" color="text.secondary">
                      Question {q.sequenceNumber}
                    </Typography>
                  </Stack>

                  <Typography variant="subtitle1" fontWeight={600}>
                    {q.sequenceNumber}. {q.questionText}
                  </Typography>

                  {q.questionType === "mcq" && q.options && (
                    <RadioGroup
                      value={selected[0] ?? ""}
                      onChange={(e) =>
                        setLocalSelections((prev) => ({ ...prev, [q.id]: [e.target.value] }))
                      }
                    >
                      {q.options.map((opt) => (
                        <FormControlLabel
                          key={opt.id}
                          value={opt.id}
                          control={<Radio size="small" />}
                          label={
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography
                                variant="body2"
                                fontWeight={revealed && correctIds.has(opt.id) ? 700 : 400}
                                color={revealed && correctIds.has(opt.id) ? "success.dark" : "text.primary"}
                              >
                                {opt.text}
                              </Typography>
                              {revealed && correctIds.has(opt.id) && (
                                <CheckCircleOutline fontSize="small" color="success" />
                              )}
                            </Stack>
                          }
                        />
                      ))}
                    </RadioGroup>
                  )}

                  {q.questionType === "multiple-select" && q.options && (
                    <FormGroup>
                      {q.options.map((opt) => (
                        <FormControlLabel
                          key={opt.id}
                          control={
                            <Checkbox
                              size="small"
                              checked={selected.includes(opt.id)}
                              onChange={() => toggleMultiOption(q.id, opt.id)}
                            />
                          }
                          label={
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography
                                variant="body2"
                                fontWeight={revealed && correctIds.has(opt.id) ? 700 : 400}
                                color={revealed && correctIds.has(opt.id) ? "success.dark" : "text.primary"}
                              >
                                {opt.text}
                              </Typography>
                              {revealed && correctIds.has(opt.id) && (
                                <CheckCircleOutline fontSize="small" color="success" />
                              )}
                            </Stack>
                          }
                        />
                      ))}
                    </FormGroup>
                  )}

                  {q.questionType === "true-false" && (
                    <RadioGroup
                      row
                      value={selected[0] ?? ""}
                      onChange={(e) =>
                        setLocalSelections((prev) => ({ ...prev, [q.id]: [e.target.value] }))
                      }
                    >
                      <FormControlLabel value="true" control={<Radio size="small" />} label="True" />
                      <FormControlLabel value="false" control={<Radio size="small" />} label="False" />
                    </RadioGroup>
                  )}

                  {!["mcq", "multiple-select", "true-false"].includes(q.questionType) && (
                    <TextField
                      size="small"
                      label="Your practice response (not saved)"
                      multiline
                      minRows={2}
                      value={localTextAnswers[q.id] ?? ""}
                      onChange={(e) =>
                        setLocalTextAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      fullWidth
                    />
                  )}

                  {activeSet.answersReleased && (
                    <Box>
                      {!revealed ? (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<VisibilityOutlined />}
                          onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                        >
                          Show Answer
                        </Button>
                      ) : (
                        <Paper
                          variant="outlined"
                          sx={{ p: 1.5, borderRadius: 1.5, bgcolor: "rgba(46, 125, 50, 0.06)", borderColor: "success.light" }}
                        >
                          <Typography variant="body2" fontWeight={600} color="success.dark">
                            Answer: {q.correctAnswer}
                          </Typography>
                          {q.explanation && (
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                              {q.explanation}
                            </Typography>
                          )}
                        </Paper>
                      )}
                    </Box>
                  )}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      </Stack>
    );
  }

  const items = pageData?.items ?? [];
  const total = pageData?.total ?? 0;

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {detailError && <Alert severity="error">{detailError}</Alert>}

      {loading ? (
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">
            {mode === "assessments" ? "Loading tests..." : "Loading practice questions..."}
          </Typography>
        </Stack>
      ) : items.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: 2 }}>
          <QuizOutlined color="action" sx={{ fontSize: 36, mb: 1 }} />
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {mode === "assessments"
              ? "No tests have been shared yet."
              : "No practice questions have been shared yet."}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {mode === "assessments"
              ? "When your teacher shares a test or assignment for this subject, it will appear here."
              : "When your teacher shares practice questions for this subject, they will appear here."}
          </Typography>
        </Paper>
      ) : (
        <Stack spacing={1.5}>
          {items.map((item) => {
            const isGraded = item.deliveryMode !== "practice";
            const latest = item.latestAttempt ?? null;
            const isUpcoming = Boolean(item.startTime && Date.parse(item.startTime) > nowMs);
            const isWindowClosed = Boolean(item.endTime && Date.parse(item.endTime) <= nowMs);
            const canStartOrResume =
              isGraded &&
              !isUpcoming &&
              !isWindowClosed &&
              (latest?.status === "in_progress" || (item.attemptCount ?? 0) < item.maxAttempts);

            const statusLabel = !isGraded
              ? "Practice"
              : latest?.status === "graded"
                ? "Graded"
                : latest?.status === "submitted" || latest?.status === "auto_submitted"
                  ? "Submitted"
                  : latest?.status === "in_progress"
                    ? "In Progress"
                    : isUpcoming
                      ? "Upcoming"
                      : isWindowClosed
                        ? "Closed"
                        : "Active";

            return (
              <Paper key={item.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={1.5}
                  alignItems={{ xs: "flex-start", sm: "center" }}
                  justifyContent="space-between"
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography variant="subtitle1" fontWeight={600}>
                        {item.assessmentName}
                      </Typography>
                      <Chip
                        size="small"
                        color={
                          statusLabel === "Graded"
                            ? "success"
                            : statusLabel === "In Progress" || statusLabel === "Active"
                              ? "primary"
                              : "default"
                        }
                        label={statusLabel}
                      />
                    </Stack>
                    {item.description && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                        {item.description}
                      </Typography>
                    )}
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                      <Chip size="small" label={`${item.questionCount} questions`} />
                      {item.totalMarks !== null && (
                        <Chip size="small" variant="outlined" label={`${item.totalMarks} marks`} />
                      )}
                      {item.durationMinutes !== null && (
                        <Chip size="small" variant="outlined" label={`${item.durationMinutes} min`} />
                      )}
                      {item.teacherName && (
                        <Chip size="small" variant="outlined" label={item.teacherName} />
                      )}
                      {!isGraded && (
                        <Chip
                          size="small"
                          variant="outlined"
                          color={item.answersReleased ? "success" : "default"}
                          label={item.answersReleased ? "Answers available" : "Answers hidden"}
                        />
                      )}
                    </Stack>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                    {!isGraded ? (
                      <Button
                        variant="contained"
                        size="small"
                        onClick={() => void openPracticeSet(item.id)}
                      >
                        Start Practice
                      </Button>
                    ) : (
                      <>
                        {canStartOrResume && (
                          <Button
                            variant="contained"
                            size="small"
                            onClick={() => router.push(`/assessments/${item.id}/take`)}
                          >
                            {latest?.status === "in_progress" ? "Continue Test" : "Start Test"}
                          </Button>
                        )}
                        {latest && latest.status !== "in_progress" && (
                          <Button
                            variant="outlined"
                            size="small"
                            onClick={() =>
                              router.push(`/assessments/${item.id}/take?attemptId=${latest.id}`)
                            }
                          >
                            View Result
                          </Button>
                        )}
                      </>
                    )}
                  </Stack>
                </Stack>
              </Paper>
            );
          })}
          <Divider />
          <TablePagination
            component="div"
            count={total}
            page={page}
            rowsPerPage={rowsPerPage}
            onPageChange={(_, nextPage) => setPage(nextPage)}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            rowsPerPageOptions={[10, 20, 50]}
          />
        </Stack>
      )}
    </Stack>
  );
}
