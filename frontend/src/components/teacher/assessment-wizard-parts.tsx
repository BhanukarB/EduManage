"use client";

import { useCallback, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  DialogActions,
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
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import { formatQuestionTypeLabel } from "@/lib/ai-api";
import {
  createAssessment,
  type DeliveryMode,
  type EligibleTargetOption,
  type TeacherAssessmentDetail,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import type { BuilderQuestionItem } from "@/components/teacher/share-questions-dialog";

export const DELIVERY_MODE_OPTIONS: {
  value: DeliveryMode;
  label: string;
  description: string;
}[] = [
  {
    value: "practice",
    label: "Practice",
    description: "Ungraded practice. Students can try at their own pace.",
  },
  {
    value: "assignment",
    label: "Assignment",
    description: "Graded homework or classwork with an optional due date.",
  },
  {
    value: "test",
    label: "Test",
    description: "Timed test with grading and attempt limits.",
  },
];

export function DeliveryModeSelect({
  value,
  onChange,
}: {
  value: DeliveryMode;
  onChange: (next: DeliveryMode) => void;
}): ReactElement {
  const active = DELIVERY_MODE_OPTIONS.find((item) => item.value === value);
  return (
    <Box>
      <TextField
        select
        label="Type"
        size="small"
        fullWidth
        value={value}
        onChange={(event) => onChange(event.target.value as DeliveryMode)}
      >
        {DELIVERY_MODE_OPTIONS.map((opt) => (
          <MenuItem key={opt.value} value={opt.value}>
            {opt.label}
          </MenuItem>
        ))}
      </TextField>
      {active && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: "block" }}>
          {active.description}
        </Typography>
      )}
    </Box>
  );
}

export function OptionalSettingsSection({
  deliveryMode,
  description,
  onDescriptionChange,
  showAnswers,
  onShowAnswersChange,
  passingMarks,
  onPassingMarksChange,
  durationMinutes,
  onDurationMinutesChange,
  maxAttempts,
  onMaxAttemptsChange,
  startTime,
  onStartTimeChange,
  endTime,
  onEndTimeChange,
}: {
  deliveryMode: DeliveryMode;
  description: string;
  onDescriptionChange: (value: string) => void;
  showAnswers?: boolean;
  onShowAnswersChange?: (value: boolean) => void;
  passingMarks: string;
  onPassingMarksChange: (value: string) => void;
  durationMinutes: string;
  onDurationMinutesChange: (value: string) => void;
  maxAttempts: string;
  onMaxAttemptsChange: (value: string) => void;
  startTime: string;
  onStartTimeChange: (value: string) => void;
  endTime: string;
  onEndTimeChange: (value: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const isGraded = deliveryMode !== "practice";

  return (
    <Box>
      <Button
        size="small"
        variant="text"
        endIcon={
          <ExpandMoreOutlined
            sx={{
              transform: open ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 200ms ease",
            }}
          />
        }
        onClick={() => setOpen((prev) => !prev)}
      >
        {open ? "Hide More Options" : "More Options (Instructions, Timing, Attempts)"}
      </Button>
      <Collapse in={open} timeout="auto">
        <Stack spacing={2} sx={{ pt: 1.5 }}>
          <TextField
            label="Instructions for students (optional)"
            size="small"
            fullWidth
            multiline
            minRows={2}
            value={description}
            onChange={(event) => onDescriptionChange(event.target.value)}
          />

          {deliveryMode === "practice" && onShowAnswersChange && (
            <FormControlLabel
              control={
                <Switch
                  checked={Boolean(showAnswers)}
                  onChange={(_, checked) => onShowAnswersChange(checked)}
                />
              }
              label="Allow students to see answers while practicing"
            />
          )}

          {isGraded && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                label="Passing marks"
                size="small"
                type="number"
                fullWidth
                value={passingMarks}
                onChange={(event) => onPassingMarksChange(event.target.value)}
                slotProps={{ htmlInput: { min: 0, step: 0.5 } }}
              />
              {deliveryMode === "test" && (
                <TextField
                  label="Time limit (minutes)"
                  size="small"
                  type="number"
                  fullWidth
                  value={durationMinutes}
                  onChange={(event) => onDurationMinutesChange(event.target.value)}
                  slotProps={{ htmlInput: { min: 1, max: 600, step: 1 } }}
                />
              )}
              <TextField
                label="Attempts allowed"
                size="small"
                type="number"
                fullWidth
                value={maxAttempts}
                onChange={(event) => onMaxAttemptsChange(event.target.value)}
                slotProps={{ htmlInput: { min: 1, max: 20, step: 1 } }}
              />
            </Stack>
          )}

          {isGraded && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                label="Available from (optional)"
                type="datetime-local"
                size="small"
                fullWidth
                value={startTime}
                onChange={(event) => onStartTimeChange(event.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                label="Due / Closes at (optional)"
                type="datetime-local"
                size="small"
                fullWidth
                value={endTime}
                onChange={(event) => onEndTimeChange(event.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Stack>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}

export function TargetAudienceSection({
  targets,
  selectedTargetKeys,
  onToggleTarget,
  loading,
  error,
  startTime,
  endTime,
  deliveryMode,
}: {
  targets: EligibleTargetOption[];
  selectedTargetKeys: string[];
  onToggleTarget: (key: string) => void;
  loading: boolean;
  error: string | null;
  startTime?: string;
  endTime?: string;
  deliveryMode: DeliveryMode;
}): ReactElement {
  const selectedTargets = targets.filter((t) =>
    selectedTargetKeys.includes(`${t.groupType}:${t.groupId}`),
  );
  const audienceNames = selectedTargets
    .map((t) => `${t.groupType === "sections" ? "Section" : "Batch"} ${t.groupName}`)
    .join(", ");

  let timingNote = "Immediately after sharing";
  if (deliveryMode !== "practice") {
    if (startTime && endTime) {
      timingNote = `From ${new Date(startTime).toLocaleString()} until ${new Date(endTime).toLocaleString()}`;
    } else if (startTime) {
      timingNote = `Starting ${new Date(startTime).toLocaleString()}`;
    } else if (endTime) {
      timingNote = `Immediately until ${new Date(endTime).toLocaleString()}`;
    }
  }

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" fontWeight={700}>
        Who should receive this?
      </Typography>
      {loading ? (
        <Stack direction="row" spacing={1} alignItems="center">
          <CircularProgress size={16} />
          <Typography variant="body2" color="text.secondary">
            Loading classes...
          </Typography>
        </Stack>
      ) : error ? (
        <Alert severity="error">{error}</Alert>
      ) : targets.length === 0 ? (
        <Alert severity="warning">
          No eligible sections or batches found for this subject.
        </Alert>
      ) : (
        <FormGroup row>
          {targets.map((opt) => {
            const key = `${opt.groupType}:${opt.groupId}`;
            const label = `${opt.groupType === "sections" ? "Section" : "Batch"} ${opt.groupName}`;
            return (
              <FormControlLabel
                key={key}
                control={
                  <Checkbox
                    size="small"
                    checked={selectedTargetKeys.includes(key)}
                    onChange={() => onToggleTarget(key)}
                  />
                }
                label={label}
              />
            );
          })}
        </FormGroup>
      )}
      <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: "action.hover" }}>
        <Typography variant="body2" fontWeight={600}>
          {audienceNames
            ? `Students in ${audienceNames} will receive this.`
            : "Select at least one section or batch to share with students."}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Available: {timingNote}
        </Typography>
      </Paper>
    </Stack>
  );
}

export function SelectedQuestionsReviewList({
  questions,
  isGraded,
  onMove,
  onRemove,
  onUpdateMarks,
}: {
  questions: BuilderQuestionItem[];
  isGraded: boolean;
  onMove: (index: number, delta: -1 | 1) => void;
  onRemove: (sourceType: "ai" | "bank", id: string) => void;
  onUpdateMarks: (sourceType: "ai" | "bank", id: string, raw: string) => void;
}): ReactElement {
  return (
    <Stack spacing={1} sx={{ maxHeight: 300, overflowY: "auto" }}>
      {questions.map((q, idx) => (
        <Paper
          key={`${q.sourceType}:${q.questionId}`}
          variant="outlined"
          sx={{ p: 1.5, borderRadius: 2 }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" fontWeight={700} color="text.secondary" sx={{ minWidth: 24 }}>
              {idx + 1}.
            </Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" noWrap>
                {q.questionText}
              </Typography>
              <Stack direction="row" spacing={0.75} sx={{ mt: 0.5 }}>
                <Chip size="small" label={formatQuestionTypeLabel(q.questionType)} />
                <Chip
                  size="small"
                  variant="outlined"
                  label={q.sourceType === "ai" ? "AI" : "My Questions"}
                />
              </Stack>
            </Box>
            {isGraded && (
              <TextField
                label="Marks"
                type="number"
                size="small"
                value={q.marks}
                onChange={(event) => onUpdateMarks(q.sourceType, q.questionId, event.target.value)}
                slotProps={{ htmlInput: { min: 0.25, step: 0.25 } }}
                sx={{ width: 84 }}
              />
            )}
            <IconButton
              size="small"
              disabled={idx === 0}
              onClick={() => onMove(idx, -1)}
              aria-label="Move up"
            >
              <ArrowUpwardOutlined fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              disabled={idx === questions.length - 1}
              onClick={() => onMove(idx, 1)}
              aria-label="Move down"
            >
              <ArrowDownwardOutlined fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              color="error"
              onClick={() => onRemove(q.sourceType, q.questionId)}
              aria-label="Remove question"
            >
              <CloseOutlined fontSize="small" />
            </IconButton>
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

export interface AssessmentWizardConfig {
  open: boolean;
  branchId: string;
  classId: string;
  subjectId: string;
  academicSessionId?: string;
  defaultGroupType?: "sections" | "batches";
  defaultGroupId?: string;
  initialDeliveryMode?: DeliveryMode;
  initialTitle?: string;
  questions: BuilderQuestionItem[];
  onChangeQuestions: (next: BuilderQuestionItem[]) => void;
  onSuccess: (created: TeacherAssessmentDetail, published: boolean) => void;
}

export interface AssessmentWizardState {
  step: number;
  setStep: (updater: number | ((prev: number) => number)) => void;
  title: string;
  setTitle: (value: string) => void;
  deliveryMode: DeliveryMode;
  setDeliveryMode: (mode: DeliveryMode) => void;
  description: string;
  setDescription: (value: string) => void;
  showAnswers: boolean;
  setShowAnswers: (value: boolean) => void;
  passingMarks: string;
  setPassingMarks: (value: string) => void;
  durationMinutes: string;
  setDurationMinutes: (value: string) => void;
  maxAttempts: string;
  setMaxAttempts: (value: string) => void;
  startTime: string;
  setStartTime: (value: string) => void;
  endTime: string;
  setEndTime: (value: string) => void;
  isGraded: boolean;
  totalMarks: number;
  targets: EligibleTargetOption[];
  selectedTargetKeys: string[];
  loadingTargets: boolean;
  targetsError: string | null;
  toggleTarget: (key: string) => void;
  moveQuestion: (index: number, delta: -1 | 1) => void;
  removeQuestion: (sourceType: "ai" | "bank", id: string) => void;
  updateQuestionMarks: (sourceType: "ai" | "bank", id: string, raw: string) => void;
  submitting: boolean;
  submitError: string | null;
  handleSubmit: (publish: boolean) => Promise<void>;
}

export function useAssessmentWizard({
  open,
  branchId,
  classId,
  subjectId,
  academicSessionId,
  defaultGroupType,
  defaultGroupId,
  initialDeliveryMode = "test",
  initialTitle = "",
  questions,
  onChangeQuestions,
  onSuccess,
}: AssessmentWizardConfig): AssessmentWizardState {
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState(initialTitle);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(initialDeliveryMode);
  const [description, setDescription] = useState("");
  const [showAnswers, setShowAnswers] = useState(initialDeliveryMode === "practice");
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
  const targetsPath =
    open && branchId && classId && subjectId ? `assessments/targets?${sp.toString()}` : null;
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
  const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);

  const moveQuestion = useCallback(
    (index: number, delta: -1 | 1): void => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= questions.length) return;
      const copy = [...questions];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, item);
      onChangeQuestions(copy);
    },
    [questions, onChangeQuestions],
  );

  const removeQuestion = useCallback(
    (sourceType: "ai" | "bank", id: string): void => {
      onChangeQuestions(
        questions.filter((q) => !(q.sourceType === sourceType && q.questionId === id)),
      );
    },
    [questions, onChangeQuestions],
  );

  const updateQuestionMarks = useCallback(
    (sourceType: "ai" | "bank", id: string, raw: string): void => {
      const parsed = Math.max(0.25, Number(raw) || 0);
      onChangeQuestions(
        questions.map((q) =>
          q.sourceType === sourceType && q.questionId === id ? { ...q, marks: parsed } : q,
        ),
      );
    },
    [questions, onChangeQuestions],
  );

  const toggleTarget = (key: string): void => {
    setSelectedTargetKeysState(() =>
      selectedTargetKeys.includes(key)
        ? selectedTargetKeys.filter((k) => k !== key)
        : [...selectedTargetKeys, key],
    );
  };

  const handleSubmit = async (publish: boolean): Promise<void> => {
    if (submitting || questions.length === 0 || !title.trim()) return;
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
        questions: questions.map((q) => ({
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
      setSubmitError(extractErrorMessage(err, "Could not save."));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    step,
    setStep,
    title,
    setTitle,
    deliveryMode,
    setDeliveryMode,
    description,
    setDescription,
    showAnswers,
    setShowAnswers,
    passingMarks,
    setPassingMarks,
    durationMinutes,
    setDurationMinutes,
    maxAttempts,
    setMaxAttempts,
    startTime,
    setStartTime,
    endTime,
    setEndTime,
    isGraded,
    totalMarks,
    targets,
    selectedTargetKeys,
    loadingTargets,
    targetsError,
    toggleTarget,
    moveQuestion,
    removeQuestion,
    updateQuestionMarks,
    submitting,
    submitError,
    handleSubmit,
  };
}

export function AssessmentSummaryCard({
  title,
  deliveryMode,
  questionCount,
  totalMarks,
  durationMinutes,
}: {
  title: string;
  deliveryMode: DeliveryMode;
  questionCount: number;
  totalMarks: number;
  durationMinutes: string;
}): ReactElement {
  const isGraded = deliveryMode !== "practice";
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
      <Stack spacing={1}>
        <Typography variant="subtitle1" fontWeight={700}>
          {title.trim() || "Untitled"}
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Chip
            size="small"
            color="primary"
            label={
              deliveryMode === "test"
                ? "Test"
                : deliveryMode === "assignment"
                  ? "Assignment"
                  : "Practice"
            }
          />
          <Chip
            size="small"
            variant="outlined"
            label={`${questionCount} ${questionCount === 1 ? "question" : "questions"}`}
          />
          {isGraded && <Chip size="small" variant="outlined" label={`${totalMarks} marks`} />}
          {deliveryMode === "test" && (
            <Chip size="small" variant="outlined" label={`${durationMinutes || 30} min`} />
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

export function AssessmentWizardActions({
  step,
  canGoNext,
  submitting,
  canSubmit,
  canPublish,
  onCancel,
  onBack,
  onNext,
  onSaveDraft,
  onPublish,
}: {
  step: number;
  canGoNext: boolean;
  submitting: boolean;
  canSubmit: boolean;
  canPublish: boolean;
  onCancel: () => void;
  onBack: () => void;
  onNext: () => void;
  onSaveDraft: () => void;
  onPublish: () => void;
}): ReactElement {
  return (
    <DialogActions sx={{ px: 3, py: 2, flexWrap: "wrap", gap: 1 }}>
      <Button onClick={onCancel} disabled={submitting}>
        Cancel
      </Button>
      <Box sx={{ flex: 1 }} />
      {step > 0 && (
        <Button onClick={onBack} disabled={submitting}>
          Back
        </Button>
      )}
      {step < 2 ? (
        <Button variant="contained" disabled={!canGoNext || submitting} onClick={onNext}>
          Next
        </Button>
      ) : (
        <>
          <Button variant="outlined" disabled={submitting || !canSubmit} onClick={onSaveDraft}>
            Save Draft
          </Button>
          <Button
            variant="contained"
            disabled={submitting || !canSubmit || !canPublish}
            startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            onClick={onPublish}
          >
            {submitting ? "Sharing..." : "Share with Students"}
          </Button>
        </>
      )}
    </DialogActions>
  );
}
