"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import AssessmentOutlined from "@mui/icons-material/AssessmentOutlined";
import LockOutlined from "@mui/icons-material/LockOutlined";
import PublishOutlined from "@mui/icons-material/PublishOutlined";
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined";
import {
  closeAssessment,
  getAssessmentReport,
  getAttemptForGrading,
  getTeacherAssessment,
  gradeAttempt,
  listAssessmentAttempts,
  listEligibleAssessmentTargets,
  publishAssessment,
  releaseAssessmentAnswers,
  type AssessmentReport,
  type TeacherAssessmentDetail,
  type TeacherAssessmentListItem,
  type TeacherAssessmentPage,
  type TeacherAttemptDetail,
  type TeacherAttemptSummary,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

function StatusChip({ status }: { status: TeacherAssessmentListItem["status"] }): ReactElement {
  if (status === "published") {
    return <Chip size="small" color="success" label="Published" />;
  }
  if (status === "closed") {
    return <Chip size="small" color="default" label="Closed" />;
  }
  if (status === "archived") {
    return <Chip size="small" color="default" label="Archived" />;
  }
  return <Chip size="small" color="warning" label="Draft" />;
}

export function SharedPracticeSetsPanel({
  branchId,
  classId,
  subjectId,
  academicSessionId,
  groupType,
  groupId,
  refreshKey,
  mode = "practice",
  onCreateClick,
}: {
  branchId: string;
  classId: string;
  subjectId?: string;
  academicSessionId?: string;
  groupType?: "sections" | "batches";
  groupId?: string;
  refreshKey: number;
  mode?: "practice" | "assessments";
  onCreateClick?: () => void;
}): ReactElement {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<TeacherAssessmentDetail | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [attemptsDialog, setAttemptsDialog] = useState<{
    assessmentId: string;
    title: string;
    attempts: TeacherAttemptSummary[];
  } | null>(null);
  const [gradingAttempt, setGradingAttempt] = useState<TeacherAttemptDetail | null>(null);
  const [gradeInputs, setGradeInputs] = useState<Record<string, { marks: string; feedback: string }>>({});
  const [savingGrades, setSavingGrades] = useState(false);
  const [reportDialog, setReportDialog] = useState<AssessmentReport | null>(null);

  const sp = new URLSearchParams({
    category: mode,
    page: String(page + 1),
    pageSize: String(rowsPerPage),
  });
  if (branchId) sp.set("branchId", branchId);
  if (classId) sp.set("classId", classId);
  if (subjectId) sp.set("subjectId", subjectId);
  if (academicSessionId) sp.set("academicSessionId", academicSessionId);
  if (groupType) sp.set("groupType", groupType);
  if (groupId) sp.set("groupId", groupId);

  const listPath = branchId && classId ? `assessments?${sp.toString()}` : null;
  const {
    data: pageData,
    loading,
    error: loadError,
    reload,
  } = useApi<TeacherAssessmentPage>(listPath, {
    fallbackError: "Could not load shared practice sets.",
  });

  useEffect(() => {
    if (refreshKey > 0) reload();
  }, [refreshKey, reload]);

  const items = pageData?.items ?? [];
  const total = pageData?.total ?? 0;
  const error = actionError ?? loadError;

  const handleOpenPreview = async (id: string): Promise<void> => {
    setPreviewLoading(true);
    setActionError(null);
    try {
      const detail = await getTeacherAssessment(id);
      setPreview(detail);
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not load practice set details."));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePublishDraft = async (item: TeacherAssessmentListItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    setNotice(null);
    try {
      let targetInputs: Array<{ sectionId?: string; batchId?: string }> = [];
      if (item.targets.length) {
        targetInputs = item.targets.map((target) => target.groupType === "sections"
          ? { sectionId: target.groupId }
          : { batchId: target.groupId });
      } else if (groupType && groupId) {
        targetInputs = [groupType === "sections" ? { sectionId: groupId } : { batchId: groupId }];
      } else {
        const eligible = await listEligibleAssessmentTargets({
          branchId: item.branchId,
          classId: item.classId,
          subjectId: item.subjectId,
          academicSessionId: item.academicSessionId,
        });
        if (eligible.length > 0) {
          const first = eligible[0];
          targetInputs = [
            first.groupType === "sections"
              ? { sectionId: first.groupId }
              : { batchId: first.groupId },
          ];
        }
      }
      if (targetInputs.length === 0) {
        setActionError("No eligible target section or batch is available for this practice set.");
        return;
      }
      const updated = await publishAssessment(item.id, targetInputs);
      setNotice(`Published "${updated.assessmentName}" to students.`);
      reload();
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not publish practice set."));
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseAnswers = async (item: TeacherAssessmentListItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await releaseAssessmentAnswers(item.id);
      setNotice(`Answers released for "${updated.assessmentName}".`);
      if (preview?.id === item.id) setPreview(updated);
      reload();
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not release answers."));
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenAttempts = async (item: TeacherAssessmentListItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    try {
      const attempts = await listAssessmentAttempts(item.id);
      setAttemptsDialog({ assessmentId: item.id, title: item.assessmentName, attempts });
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not load submissions."));
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenReport = async (item: TeacherAssessmentListItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    try {
      const report = await getAssessmentReport(item.id);
      setReportDialog(report);
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not load assessment report."));
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenGrading = async (assessmentId: string, attemptId: string): Promise<void> => {
    setBusyId(attemptId);
    setActionError(null);
    try {
      const detail = await getAttemptForGrading(assessmentId, attemptId);
      const inputs: Record<string, { marks: string; feedback: string }> = {};
      for (const q of detail.questions) {
        inputs[q.id] = {
          marks: q.marksAwarded !== null ? String(q.marksAwarded) : "",
          feedback: q.teacherFeedback ?? "",
        };
      }
      setGradeInputs(inputs);
      setGradingAttempt(detail);
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not load attempt for grading."));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveGrades = async (): Promise<void> => {
    if (!gradingAttempt || savingGrades) return;
    setSavingGrades(true);
    setActionError(null);
    try {
      const grades = gradingAttempt.questions
        .filter((q) => gradeInputs[q.id]?.marks !== "")
        .map((q) => ({
          assessmentQuestionId: q.id,
          marksAwarded: Number(gradeInputs[q.id].marks),
          teacherFeedback: gradeInputs[q.id].feedback.trim() || undefined,
        }));
      if (grades.length === 0) return;

      const updated = await gradeAttempt(
        gradingAttempt.assessmentId,
        gradingAttempt.attemptId,
        grades,
      );
      setGradingAttempt(null);
      setNotice(`Saved grades for ${updated.studentName || "student"} (${updated.obtainedMarks ?? 0} / ${updated.totalMarksSnapshot}).`);
      if (attemptsDialog) {
        const refreshed = await listAssessmentAttempts(attemptsDialog.assessmentId);
        setAttemptsDialog({ ...attemptsDialog, attempts: refreshed });
      }
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not save grades."));
    } finally {
      setSavingGrades(false);
    }
  };

  const handleCloseSet = async (item: TeacherAssessmentListItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await closeAssessment(item.id);
      setNotice(`Closed "${updated.assessmentName}".`);
      if (preview?.id === item.id) setPreview(updated);
      reload();
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not close practice set."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {loading ? (
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">
            {mode === "assessments" ? "Loading assessments..." : "Loading shared practice sets..."}
          </Typography>
        </Stack>
      ) : items.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            {mode === "assessments" ? "No assessments created yet" : "No practice sets shared yet"}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={onCreateClick ? { mb: 2 } : undefined}>
            {mode === "assessments"
              ? "Click Create Assessment to select questions and assign an assessment to students."
              : "Select verified questions in the AI Question Bank tab and click Share with Students."}
          </Typography>
          {onCreateClick && (
            <Button variant="contained" onClick={onCreateClick}>
              Create Assessment
            </Button>
          )}
        </Paper>
      ) : (
        <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Title</TableCell>
                  <TableCell>Targets</TableCell>
                  <TableCell>Questions</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Answers</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((item) => {
                  const busy = busyId === item.id;
                  return (
                    <TableRow key={item.id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {item.assessmentName}
                        </Typography>
                        <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.25 }}>
                          <Chip
                            size="small"
                            variant="outlined"
                            label={
                              item.deliveryMode === "test"
                                ? "Timed Test"
                                : item.deliveryMode === "assignment"
                                  ? "Assignment"
                                  : "Practice"
                            }
                            sx={{ height: 20, fontSize: "0.7rem" }}
                          />
                          {item.totalMarks !== null && (
                            <Typography variant="caption" color="text.secondary">
                              {item.totalMarks} marks
                            </Typography>
                          )}
                          {item.durationMinutes !== null && (
                            <Typography variant="caption" color="text.secondary">
                              • {item.durationMinutes} min
                            </Typography>
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {item.targets.length === 0 ? (
                          <Typography variant="caption" color="text.secondary">
                            Not assigned
                          </Typography>
                        ) : (
                          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                            {item.targets.map((t) => (
                              <Chip
                                key={t.id}
                                size="small"
                                variant="outlined"
                                label={`${t.groupType === "sections" ? "Sec" : "Batch"} ${t.groupName}`}
                              />
                            ))}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell>{item.questionCount}</TableCell>
                      <TableCell>
                        <StatusChip status={item.status} />
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={item.answersReleased ? "success" : "default"}
                          label={item.answersReleased ? "Visible" : "Hidden"}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={0.75} justifyContent="flex-end">
                          <Button
                            size="small"
                            startIcon={<VisibilityOutlined />}
                            disabled={busy || previewLoading}
                            onClick={() => void handleOpenPreview(item.id)}
                          >
                            Preview
                          </Button>
                          {item.status === "draft" && (
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={<PublishOutlined />}
                              disabled={busy}
                              onClick={() => void handlePublishDraft(item)}
                            >
                              Publish
                            </Button>
                          )}
                          {(item.status === "published" || item.status === "closed") &&
                            !item.answersReleased &&
                            (item.deliveryMode !== "test" || item.status === "closed") && (
                            <Button
                              size="small"
                              variant="outlined"
                              disabled={busy}
                              onClick={() => void handleReleaseAnswers(item)}
                            >
                              Release Answers
                            </Button>
                          )}
                          {item.deliveryMode !== "practice" && item.status !== "draft" && (
                            <>
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={busy}
                                onClick={() => void handleOpenAttempts(item)}
                              >
                                Submissions
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                startIcon={<AssessmentOutlined />}
                                disabled={busy}
                                onClick={() => void handleOpenReport(item)}
                              >
                                Report
                              </Button>
                            </>
                          )}
                          {item.status === "published" && (
                            <Button
                              size="small"
                              color="inherit"
                              startIcon={<LockOutlined />}
                              disabled={busy}
                              onClick={() => void handleCloseSet(item)}
                            >
                              Close
                            </Button>
                          )}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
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
        </Paper>
      )}

      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} maxWidth="md" fullWidth>
        <DialogTitle>{preview?.assessmentName ?? "Practice Set Preview"}</DialogTitle>
        <DialogContent dividers>
          {preview && (
            <Stack spacing={2}>
              {preview.description && (
                <Typography variant="body2" color="text.secondary">
                  {preview.description}
                </Typography>
              )}
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <StatusChip status={preview.status} />
                <Chip
                  size="small"
                  variant="outlined"
                  label={`${preview.questions.length} questions`}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  color={preview.answersReleased ? "success" : "default"}
                  label={preview.answersReleased ? "Answers visible" : "Answers hidden"}
                />
              </Stack>
              <Divider />
              {preview.questions.map((q) => (
                <Paper key={q.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                  <Stack spacing={1}>
                    <Typography variant="subtitle2" fontWeight={600}>
                      {q.sequenceNumber}. {q.questionText}
                    </Typography>
                    {q.options && (
                      <Stack spacing={0.5} sx={{ pl: 2 }}>
                        {q.options.map((opt) => (
                          <Typography
                            key={opt.id}
                            variant="body2"
                            color={
                              q.correctOptionIds.includes(opt.id) ? "success.dark" : "text.primary"
                            }
                            fontWeight={q.correctOptionIds.includes(opt.id) ? 600 : 400}
                          >
                            • {opt.text}
                          </Typography>
                        ))}
                      </Stack>
                    )}
                    <Box sx={{ bgcolor: "action.hover", p: 1.25, borderRadius: 1.5 }}>
                      <Typography variant="caption" fontWeight={600} display="block">
                        Answer: {q.correctAnswer}
                      </Typography>
                      {q.explanation && (
                        <Typography variant="caption" color="text.secondary">
                          {q.explanation}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreview(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(attemptsDialog)}
        onClose={() => setAttemptsDialog(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Submissions — {attemptsDialog?.title}</DialogTitle>
        <DialogContent dividers>
          {attemptsDialog && attemptsDialog.attempts.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No student submissions yet.
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Student</TableCell>
                    <TableCell>Attempt</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Score</TableCell>
                    <TableCell>Submitted</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {attemptsDialog?.attempts.map((a) => (
                    <TableRow key={a.attemptId}>
                      <TableCell>{a.studentName || a.studentUserId}</TableCell>
                      <TableCell>#{a.attemptNumber}</TableCell>
                      <TableCell>
                        <Chip size="small" label={a.status} />
                      </TableCell>
                      <TableCell>
                        {a.obtainedMarks !== null
                          ? `${a.obtainedMarks} / ${a.totalMarksSnapshot}`
                          : `— / ${a.totalMarksSnapshot}`}
                      </TableCell>
                      <TableCell>
                        {a.submittedAt ? new Date(a.submittedAt).toLocaleString() : "In progress"}
                      </TableCell>
                      <TableCell align="right">
                        {a.status !== "in_progress" && attemptsDialog && (
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={busyId === a.attemptId}
                            onClick={() => void handleOpenGrading(attemptsDialog.assessmentId, a.attemptId)}
                          >
                            {a.status === "graded" ? "Review" : "Grade"}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAttemptsDialog(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(gradingAttempt)}
        onClose={savingGrades ? undefined : () => setGradingAttempt(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>
          Grade Submission — {gradingAttempt?.studentName || gradingAttempt?.studentUserId} (Attempt #{gradingAttempt?.attemptNumber})
        </DialogTitle>
        <DialogContent dividers>
          {gradingAttempt && (
            <Stack spacing={2}>
              {gradingAttempt.questions.map((q) => {
                const inp = gradeInputs[q.id] ?? { marks: "", feedback: "" };
                return (
                  <Paper key={q.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                    <Stack spacing={1.25}>
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography variant="subtitle2" fontWeight={600}>
                          {q.sequenceNumber}. {q.questionText}
                        </Typography>
                        <Chip size="small" label={`Max ${q.marks ?? 0} marks`} variant="outlined" />
                      </Stack>
                      <Typography variant="body2" color="text.secondary">
                        Student response:{" "}
                        {q.selectedOptions?.length && q.options
                          ? q.selectedOptions
                              .map((id) => q.options?.find((o) => o.id === id)?.text ?? id)
                              .join(", ")
                          : q.answerText || "No response"}
                      </Typography>
                      <Typography variant="caption" color="success.dark">
                        Reference answer: {q.correctAnswer}
                      </Typography>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                        <TextField
                          label="Marks awarded"
                          type="number"
                          size="small"
                          value={inp.marks}
                          onChange={(e) =>
                            setGradeInputs((prev) => ({
                              ...prev,
                              [q.id]: { ...inp, marks: e.target.value },
                            }))
                          }
                          inputProps={{ min: 0, max: q.marks ?? 1000, step: 0.25 }}
                          sx={{ width: 150 }}
                          disabled={savingGrades}
                        />
                        <TextField
                          label="Teacher feedback (optional)"
                          size="small"
                          value={inp.feedback}
                          onChange={(e) =>
                            setGradeInputs((prev) => ({
                              ...prev,
                              [q.id]: { ...inp, feedback: e.target.value },
                            }))
                          }
                          fullWidth
                          disabled={savingGrades}
                        />
                      </Stack>
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setGradingAttempt(null)} disabled={savingGrades}>
            Cancel
          </Button>
          <Button variant="contained" disabled={savingGrades} onClick={() => void handleSaveGrades()}>
            {savingGrades ? "Saving..." : "Save Grades"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(reportDialog)}
        onClose={() => setReportDialog(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Report — {reportDialog?.assessmentName}</DialogTitle>
        <DialogContent dividers>
          {reportDialog && (
            <Stack spacing={2}>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip size="small" label={`Attempts: ${reportDialog.totalAttempts}`} />
                <Chip size="small" color="success" label={`Graded: ${reportDialog.gradedCount}`} />
                <Chip size="small" color="warning" label={`Pending: ${reportDialog.pendingManualCount}`} />
                {reportDialog.averageMarks !== null && (
                  <Chip
                    size="small"
                    color="primary"
                    label={`Avg: ${reportDialog.averageMarks} / ${reportDialog.totalMarks ?? 0}`}
                  />
                )}
                {reportDialog.highestMarks !== null && (
                  <Chip size="small" variant="outlined" label={`High: ${reportDialog.highestMarks}`} />
                )}
                {reportDialog.lowestMarks !== null && (
                  <Chip size="small" variant="outlined" label={`Low: ${reportDialog.lowestMarks}`} />
                )}
                {reportDialog.passRate !== null && (
                  <Chip size="small" color="info" label={`Pass rate: ${reportDialog.passRate}%`} />
                )}
              </Stack>
              <Divider />
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>#</TableCell>
                      <TableCell>Question</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell>Max</TableCell>
                      <TableCell>Answered</TableCell>
                      <TableCell>Correct</TableCell>
                      <TableCell>Avg Score</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {reportDialog.questions.map((q) => (
                      <TableRow key={q.assessmentQuestionId}>
                        <TableCell>{q.sequenceNumber}</TableCell>
                        <TableCell sx={{ maxWidth: 280 }}>
                          <Typography variant="body2" noWrap>
                            {q.questionText}
                          </Typography>
                        </TableCell>
                        <TableCell>{q.questionType}</TableCell>
                        <TableCell>{q.maxMarks}</TableCell>
                        <TableCell>{q.answeredCount}</TableCell>
                        <TableCell>{q.correctCount}</TableCell>
                        <TableCell>{q.averageAwarded ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReportDialog(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
