"use client";

import { useState, type ReactElement } from "react";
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
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import ArrowDownwardOutlined from "@mui/icons-material/ArrowDownwardOutlined";
import ArrowUpwardOutlined from "@mui/icons-material/ArrowUpwardOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import { formatQuestionTypeLabel } from "@/lib/ai-api";
import {
  createAssessment,
  type DeliveryMode,
  type EligibleTargetOption,
  type TeacherAssessmentDetail,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

export interface BuilderQuestionItem {
  sourceType: "ai" | "bank";
  questionId: string;
  questionText: string;
  questionType: string;
  sourceUpdatedAt?: string;
  marks: number;
}

export function ShareQuestionsDialog({
  open,
  onClose,
  branchId,
  classId,
  subjectId,
  subjectName,
  academicSessionId,
  defaultGroupType,
  defaultGroupId,
  selectedQuestions,
  onChangeQuestions,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  branchId: string;
  classId: string;
  subjectId: string;
  subjectName?: string;
  academicSessionId?: string;
  defaultGroupType?: "sections" | "batches";
  defaultGroupId?: string;
  selectedQuestions: BuilderQuestionItem[];
  onChangeQuestions: (questions: BuilderQuestionItem[]) => void;
  onSuccess: (created: TeacherAssessmentDetail, published: boolean) => void;
}): ReactElement {
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("practice");
  const [title, setTitle] = useState(
    subjectName ? `${subjectName} — Practice Questions` : "Practice Questions",
  );
  const [description, setDescription] = useState("");
  const [showAnswers, setShowAnswers] = useState(false);
  const [passingMarks, setPassingMarks] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [maxAttempts, setMaxAttempts] = useState("1");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [selectedTargetKeysState, setSelectedTargetKeysState] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const sp = new URLSearchParams({ branchId, classId, subjectId });
  if (academicSessionId) sp.set("academicSessionId", academicSessionId);
  const targetsPath = open && branchId && classId && subjectId ? `assessments/targets?${sp.toString()}` : null;
  const {
    data: targetsData,
    loading: loadingTargets,
    error: targetsError,
  } = useApi<EligibleTargetOption[]>(targetsPath, {
    fallbackError: "Could not load eligible groups.",
  });

  const targets = targetsData ?? [];
  const validKeySet = new Set(targets.map((o) => `${o.groupType}:${o.groupId}`));
  const selectedTargetKeys = (() => {
    if (selectedTargetKeysState !== null) {
      return selectedTargetKeysState.filter((k) => validKeySet.has(k));
    }
    const defaultKey =
      defaultGroupType && defaultGroupId ? `${defaultGroupType}:${defaultGroupId}` : "";
    if (defaultKey && validKeySet.has(defaultKey)) return [defaultKey];
    if (targets.length === 1) {
      return [`${targets[0].groupType}:${targets[0].groupId}`];
    }
    return [];
  })();

  const isGraded = deliveryMode !== "practice";
  const totalMarks = selectedQuestions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);

  const moveQuestion = (index: number, delta: -1 | 1): void => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= selectedQuestions.length) return;
    const copy = [...selectedQuestions];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, item);
    onChangeQuestions(copy);
  };

  const removeQuestion = (sourceType: "ai" | "bank", id: string): void => {
    onChangeQuestions(
      selectedQuestions.filter((q) => !(q.sourceType === sourceType && q.questionId === id)),
    );
  };

  const updateQuestionMarks = (sourceType: "ai" | "bank", id: string, raw: string): void => {
    const parsed = Math.max(0.25, Number(raw) || 0);
    onChangeQuestions(
      selectedQuestions.map((q) =>
        q.sourceType === sourceType && q.questionId === id ? { ...q, marks: parsed } : q,
      ),
    );
  };

  const toggleTarget = (key: string): void => {
    setSelectedTargetKeysState(() =>
      selectedTargetKeys.includes(key)
        ? selectedTargetKeys.filter((k) => k !== key)
        : [...selectedTargetKeys, key],
    );
  };

  const handleModeChange = (nextMode: DeliveryMode): void => {
    setDeliveryMode(nextMode);
    if (nextMode === "test") setShowAnswers(false);
    const suffix =
      nextMode === "test"
        ? "Timed Test"
        : nextMode === "assignment"
          ? "Assignment"
          : "Practice Questions";
    if (subjectName) {
      setTitle(`${subjectName} — ${suffix}`);
    }
  };

  const handleSubmit = async (publish: boolean): Promise<void> => {
    if (submitting || selectedQuestions.length === 0 || !title.trim()) return;
    if (publish && selectedTargetKeys.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const targetInputs = selectedTargetKeys.map((key) => {
        const [groupType, groupId] = key.split(":");
        return groupType === "sections" ? { sectionId: groupId } : { batchId: groupId };
      });
      const created = await createAssessment({
        assessmentName: title.trim(),
        deliveryMode,
        branchId,
        classId,
        subjectId,
        academicSessionId,
        description: description.trim() || undefined,
        answerReleaseMode:
          deliveryMode === "test" ? "hidden" : showAnswers ? "immediate" : "hidden",
        ...(isGraded && passingMarks !== "" ? { passingMarks: Number(passingMarks) } : {}),
        ...(deliveryMode === "test" ? { durationMinutes: Number(durationMinutes) || 30 } : {}),
        ...(isGraded ? { maxAttempts: Math.max(1, Number(maxAttempts) || 1) } : {}),
        ...(isGraded && startTime ? { startTime: new Date(startTime).toISOString() } : {}),
        ...(isGraded && endTime ? { endTime: new Date(endTime).toISOString() } : {}),
        questions: selectedQuestions.map((q) => ({
          sourceType: q.sourceType,
          questionId: q.questionId,
          ...(q.sourceUpdatedAt ? { sourceUpdatedAt: q.sourceUpdatedAt } : {}),
          ...(isGraded ? { marks: q.marks } : {}),
        })),
        targets: publish ? targetInputs : undefined,
        publish,
      });
      onSuccess(created, publish);
    } catch (err) {
      setSubmitError(extractErrorMessage(err, "Could not save assessment."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Build &amp; Share Assessment</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          {submitError && <Alert severity="error">{submitError}</Alert>}

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              select
              label="Delivery mode"
              value={deliveryMode}
              onChange={(e) => handleModeChange(e.target.value as DeliveryMode)}
              sx={{ minWidth: 180 }}
              disabled={submitting}
            >
              <MenuItem value="practice">Practice Set</MenuItem>
              <MenuItem value="assignment">Assignment</MenuItem>
              <MenuItem value="test">Timed Test</MenuItem>
            </TextField>

            <TextField
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              fullWidth
              required
              disabled={submitting}
              inputProps={{ maxLength: 200 }}
            />
          </Stack>

          <TextField
            label="Instructions or description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            disabled={submitting}
            inputProps={{ maxLength: 2000 }}
          />

          {isGraded && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} flexWrap="wrap" useFlexGap>
              <TextField
                label="Total marks (auto)"
                value={totalMarks}
                size="small"
                InputProps={{ readOnly: true }}
                sx={{ width: 150 }}
              />
              <TextField
                label="Passing marks"
                type="number"
                size="small"
                value={passingMarks}
                onChange={(e) => setPassingMarks(e.target.value)}
                inputProps={{ min: 0, max: totalMarks, step: 0.5 }}
                sx={{ width: 150 }}
                disabled={submitting}
              />
              {deliveryMode === "test" && (
                <TextField
                  label="Duration (minutes)"
                  type="number"
                  size="small"
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  inputProps={{ min: 1, max: 600 }}
                  sx={{ width: 160 }}
                  disabled={submitting}
                />
              )}
              <TextField
                label="Max attempts"
                type="number"
                size="small"
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
                inputProps={{ min: 1, max: 20 }}
                sx={{ width: 130 }}
                disabled={submitting}
              />
              <TextField
                label="Available from"
                type="datetime-local"
                size="small"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                disabled={submitting}
              />
              <TextField
                label={deliveryMode === "assignment" ? "Due date / end" : "Available until"}
                type="datetime-local"
                size="small"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                disabled={submitting}
              />
            </Stack>
          )}

          <Box>
            <Typography variant="subtitle2" fontWeight={600} gutterBottom>
              Target sections / batches
            </Typography>
            {loadingTargets ? (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={16} />
                <Typography variant="body2" color="text.secondary">
                  Loading authorized groups...
                </Typography>
              </Stack>
            ) : targetsError ? (
              <Alert severity="error">{targetsError}</Alert>
            ) : targets.length === 0 ? (
              <Alert severity="warning">
                You are not assigned to teach this subject in any active section or batch for the current session.
              </Alert>
            ) : (
              <FormGroup row>
                {targets.map((t) => {
                  const key = `${t.groupType}:${t.groupId}`;
                  return (
                    <FormControlLabel
                      key={key}
                      control={
                        <Checkbox
                          checked={selectedTargetKeys.includes(key)}
                          onChange={() => toggleTarget(key)}
                          disabled={submitting}
                        />
                      }
                      label={`${t.groupType === "sections" ? "Section" : "Batch"} ${t.groupName}`}
                    />
                  );
                })}
              </FormGroup>
            )}
          </Box>

          {deliveryMode !== "test" && (
            <FormControlLabel
              control={
                <Switch
                  checked={showAnswers}
                  onChange={(e) => setShowAnswers(e.target.checked)}
                  disabled={submitting}
                />
              }
              label={
                deliveryMode === "practice"
                  ? "Show answers and explanations to students"
                  : "Release answers immediately after submission"
              }
            />
          )}

          <Divider />

          <Box>
            <Typography variant="subtitle2" fontWeight={600} gutterBottom>
              Selected questions ({selectedQuestions.length})
            </Typography>
            {selectedQuestions.length === 0 ? (
              <Alert severity="info">Select at least one verified AI or custom bank question.</Alert>
            ) : (
              <Stack spacing={1} sx={{ maxHeight: 280, overflowY: "auto", pr: 0.5 }}>
                {selectedQuestions.map((q, idx) => (
                  <Paper
                    key={`${q.sourceType}:${q.questionId}`}
                    variant="outlined"
                    sx={{ p: 1.25, borderRadius: 1.5, display: "flex", alignItems: "center", gap: 1 }}
                  >
                    <Typography variant="body2" fontWeight={700} color="primary.main" sx={{ minWidth: 24 }}>
                      {idx + 1}.
                    </Typography>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap>
                        {q.questionText}
                      </Typography>
                      <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
                        <Chip
                          size="small"
                          label={q.sourceType === "ai" ? "AI" : "Bank"}
                          color={q.sourceType === "ai" ? "primary" : "secondary"}
                          variant="outlined"
                          sx={{ height: 20, fontSize: "0.7rem" }}
                        />
                        <Chip
                          size="small"
                          label={formatQuestionTypeLabel(q.questionType)}
                          sx={{ height: 20, fontSize: "0.7rem" }}
                        />
                      </Stack>
                    </Box>
                    {isGraded && (
                      <TextField
                        label="Marks"
                        type="number"
                        size="small"
                        value={q.marks}
                        onChange={(e) => updateQuestionMarks(q.sourceType, q.questionId, e.target.value)}
                        inputProps={{ min: 0.25, step: 0.25 }}
                        sx={{ width: 85 }}
                        disabled={submitting}
                      />
                    )}
                    <IconButton
                      size="small"
                      aria-label={`Move question ${idx + 1} up`}
                      disabled={idx === 0 || submitting}
                      onClick={() => moveQuestion(idx, -1)}
                    >
                      <ArrowUpwardOutlined fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Move question ${idx + 1} down`}
                      disabled={idx === selectedQuestions.length - 1 || submitting}
                      onClick={() => moveQuestion(idx, 1)}
                    >
                      <ArrowDownwardOutlined fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Remove question ${idx + 1}`}
                      disabled={submitting}
                      onClick={() => removeQuestion(q.sourceType, q.questionId)}
                    >
                      <CloseOutlined fontSize="small" />
                    </IconButton>
                  </Paper>
                ))}
              </Stack>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="outlined"
          disabled={submitting || selectedQuestions.length === 0 || !title.trim()}
          onClick={() => void handleSubmit(false)}
        >
          Save Draft
        </Button>
        <Button
          variant="contained"
          disabled={
            submitting ||
            selectedQuestions.length === 0 ||
            !title.trim() ||
            selectedTargetKeys.length === 0
          }
          onClick={() => void handleSubmit(true)}
        >
          {submitting ? "Sharing..." : "Publish to Students"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
