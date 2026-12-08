"use client";

import { useMemo, useState, type ReactElement } from "react";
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
  Tab,
  TablePagination,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import ArrowDownwardOutlined from "@mui/icons-material/ArrowDownwardOutlined";
import ArrowUpwardOutlined from "@mui/icons-material/ArrowUpwardOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import {
  formatQuestionTypeLabel,
  type StudyMaterialAiDocumentMapping,
} from "@/lib/ai-api";
import { useAiContext, useAiQuestions } from "@/lib/use-ai";
import {
  createAssessment,
  type BankQuestionPage,
  type DeliveryMode,
  type EligibleTargetOption,
  type TeacherAssessmentDetail,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import type { BuilderQuestionItem } from "@/components/teacher/share-questions-dialog";

export function CreateAssessmentDialog({
  open,
  onClose,
  branchId,
  classId,
  subjectId,
  academicSessionId,
  defaultGroupType,
  defaultGroupId,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  branchId: string;
  classId: string;
  subjectId: string;
  academicSessionId?: string;
  defaultGroupType?: "sections" | "batches";
  defaultGroupId?: string;
  onSuccess: (created: TeacherAssessmentDetail, published: boolean) => void;
}): ReactElement {
  const aiContext = useAiContext();
  const [assessmentName, setAssessmentName] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("assignment");
  const [description, setDescription] = useState("");
  const [passingMarks, setPassingMarks] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [maxAttempts, setMaxAttempts] = useState("1");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [selectedTargetKeysState, setSelectedTargetKeysState] = useState<string[] | null>(null);
  const [selectedQuestions, setSelectedQuestions] = useState<BuilderQuestionItem[]>([]);
  const [sourceTab, setSourceTab] = useState<"custom" | "ai">("custom");

  // Custom question bank search & pagination
  const [bankSearch, setBankSearch] = useState("");
  const [bankPage, setBankPage] = useState(0);
  const [bankRowsPerPage, setBankRowsPerPage] = useState(10);

  // AI question bank filter & pagination
  const [aiDocumentId, setAiDocumentId] = useState("");
  const [aiSearch, setAiSearch] = useState("");
  const [aiPage, setAiPage] = useState(0);
  const [aiRowsPerPage, setAiRowsPerPage] = useState(10);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const targetsSp = new URLSearchParams({ branchId, classId, subjectId });
  if (academicSessionId) targetsSp.set("academicSessionId", academicSessionId);
  const targetsPath =
    open && branchId && classId && subjectId ? `assessments/targets?${targetsSp.toString()}` : null;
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

  // Custom question bank fetch
  const bankSp = new URLSearchParams({
    branchId,
    classId,
    subjectId,
    page: String(bankPage + 1),
    pageSize: String(bankRowsPerPage),
  });
  if (bankSearch.trim()) bankSp.set("search", bankSearch.trim());
  const bankPath = open && subjectId ? `question-bank?${bankSp.toString()}` : null;
  const {
    data: bankData,
    loading: loadingBank,
    error: bankError,
  } = useApi<BankQuestionPage>(bankPath, {
    fallbackError: "Could not load custom question bank.",
  });

  // AI documents for this class & subject
  const aiDocsSp = new URLSearchParams({ materialType: "1" });
  if (subjectId) aiDocsSp.set("subjectId", subjectId);
  const aiDocsPath =
    open && branchId && classId
      ? `organisations/branches/${branchId}/classes/${classId}/study-materials/ai-documents?${aiDocsSp.toString()}`
      : null;
  const { data: aiMappings } = useApi<StudyMaterialAiDocumentMapping[]>(aiDocsPath, {
    fallbackError: "Could not load AI question documents.",
  });
  const scopedDocIds = useMemo(() => (aiMappings ?? []).map((m) => m.aiDocumentId), [aiMappings]);

  const aiQueryEnabled = open && sourceTab === "ai" && aiContext.hasRead && scopedDocIds.length > 0;
  const {
    questions: aiQuestions,
    total: aiTotal,
    loading: loadingAi,
    error: aiError,
  } = useAiQuestions(
    {
      ...(aiDocumentId ? { documentId: aiDocumentId } : { documentIds: scopedDocIds }),
      verificationStatus: 1,
      ...(aiSearch.trim() ? { keyword: aiSearch.trim() } : {}),
      limit: aiRowsPerPage,
      offset: aiPage * aiRowsPerPage,
    },
    aiQueryEnabled,
  );

  const selectedKeys = useMemo(
    () => new Set(selectedQuestions.map((q) => `${q.sourceType}:${q.questionId}`)),
    [selectedQuestions],
  );

  const toggleQuestion = (item: BuilderQuestionItem): void => {
    const key = `${item.sourceType}:${item.questionId}`;
    if (selectedKeys.has(key)) {
      setSelectedQuestions((prev) =>
        prev.filter((q) => `${q.sourceType}:${q.questionId}` !== key),
      );
    } else {
      setSelectedQuestions((prev) => [...prev, item]);
    }
  };

  const moveQuestion = (index: number, delta: -1 | 1): void => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= selectedQuestions.length) return;
    const copy = [...selectedQuestions];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, item);
    setSelectedQuestions(copy);
  };

  const removeQuestion = (sourceType: "ai" | "bank", id: string): void => {
    setSelectedQuestions((prev) =>
      prev.filter((q) => !(q.sourceType === sourceType && q.questionId === id)),
    );
  };

  const updateQuestionMarks = (sourceType: "ai" | "bank", id: string, raw: string): void => {
    const parsed = Math.max(0.25, Number(raw) || 0);
    setSelectedQuestions((prev) =>
      prev.map((q) =>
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

  const totalMarks = selectedQuestions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);

  const handleSubmit = async (publish: boolean): Promise<void> => {
    if (submitting || selectedQuestions.length === 0 || !assessmentName.trim()) return;
    if (publish && selectedTargetKeys.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const targetInputs = selectedTargetKeys.map((key) => {
        const [groupType, groupId] = key.split(":");
        return groupType === "sections" ? { sectionId: groupId } : { batchId: groupId };
      });
      const created = await createAssessment({
        assessmentName: assessmentName.trim(),
        deliveryMode,
        branchId,
        classId,
        subjectId,
        academicSessionId,
        description: description.trim() || undefined,
        answerReleaseMode: "hidden",
        ...(passingMarks !== "" ? { passingMarks: Number(passingMarks) } : {}),
        ...(deliveryMode === "test" ? { durationMinutes: Number(durationMinutes) || 30 } : {}),
        maxAttempts: Math.max(1, Number(maxAttempts) || 1),
        ...(startTime ? { startTime: new Date(startTime).toISOString() } : {}),
        ...(endTime ? { endTime: new Date(endTime).toISOString() } : {}),
        questions: selectedQuestions.map((q) => ({
          sourceType: q.sourceType,
          questionId: q.questionId,
          ...(q.sourceUpdatedAt ? { sourceUpdatedAt: q.sourceUpdatedAt } : {}),
          marks: q.marks,
        })),
        targets: targetInputs,
        publish,
      });
      onSuccess(created, publish);
    } catch (err) {
      setSubmitError(extractErrorMessage(err, "Could not create assessment."));
    } finally {
      setSubmitting(false);
    }
  };

  const bankItems = bankData?.items ?? [];
  const bankTotal = bankData?.total ?? 0;

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Create Assessment</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          {submitError && <Alert severity="error">{submitError}</Alert>}

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              label="Assessment Name"
              placeholder="e.g. Chapter 1 Assessment"
              value={assessmentName}
              onChange={(e) => setAssessmentName(e.target.value)}
              fullWidth
              required
              disabled={submitting}
              inputProps={{ maxLength: 200 }}
            />
            <TextField
              select
              label="Assessment Type"
              value={deliveryMode}
              onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
              sx={{ minWidth: 180 }}
              disabled={submitting}
            >
              <MenuItem value="assignment">Assignment</MenuItem>
              <MenuItem value="test">Timed Test</MenuItem>
            </TextField>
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

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} flexWrap="wrap" useFlexGap>
            <TextField
              label="Total marks (auto)"
              value={totalMarks}
              size="small"
              InputProps={{ readOnly: true }}
              sx={{ width: 150 }}
            />
            <TextField
              label="Passing marks (optional)"
              type="number"
              size="small"
              value={passingMarks}
              onChange={(e) => setPassingMarks(e.target.value)}
              inputProps={{ min: 0, max: totalMarks || undefined, step: 0.5 }}
              sx={{ width: 170 }}
              disabled={submitting}
            />
            {deliveryMode === "test" && (
              <TextField
                label="Duration (minutes)"
                type="number"
                size="small"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                inputProps={{ min: 1, max: 600 }}
                sx={{ width: 150 }}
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
              label="Start time (optional)"
              type="datetime-local"
              size="small"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              InputLabelProps={{ shrink: true }}
              disabled={submitting}
            />
            <TextField
              label="Due / end time (optional)"
              type="datetime-local"
              size="small"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              InputLabelProps={{ shrink: true }}
              disabled={submitting}
            />
          </Stack>

          <Box>
            <Typography variant="subtitle2" fontWeight={600} gutterBottom>
              Assign to sections / batches
            </Typography>
            {loadingTargets ? (
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={16} />
                <Typography variant="body2" color="text.secondary">
                  Loading eligible groups...
                </Typography>
              </Stack>
            ) : targetsError ? (
              <Alert severity="error">{targetsError}</Alert>
            ) : targets.length === 0 ? (
              <Alert severity="warning">
                No eligible section or batch was found for this subject. You can save as draft and assign later.
              </Alert>
            ) : (
              <FormGroup row>
                {targets.map((opt) => {
                  const key = `${opt.groupType}:${opt.groupId}`;
                  return (
                    <FormControlLabel
                      key={key}
                      control={
                        <Checkbox
                          size="small"
                          checked={selectedTargetKeys.includes(key)}
                          onChange={() => toggleTarget(key)}
                          disabled={submitting}
                        />
                      }
                      label={`${opt.groupType === "sections" ? "Section" : "Batch"}: ${opt.groupName}`}
                    />
                  );
                })}
              </FormGroup>
            )}
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle2" fontWeight={600} gutterBottom>
              Select Questions ({selectedQuestions.length} selected)
            </Typography>
            <Tabs
              value={sourceTab}
              onChange={(_, next: "custom" | "ai") => setSourceTab(next)}
              sx={{ borderBottom: 1, borderColor: "divider", mb: 1.5 }}
            >
              <Tab label="Custom Question Bank" value="custom" />
              <Tab label="Verified AI Questions" value="ai" />
            </Tabs>

            {sourceTab === "custom" ? (
              <Stack spacing={1.5}>
                <TextField
                  size="small"
                  label="Search custom questions"
                  value={bankSearch}
                  onChange={(e) => {
                    setBankSearch(e.target.value);
                    setBankPage(0);
                  }}
                />
                {bankError && <Alert severity="error">{bankError}</Alert>}
                {loadingBank ? (
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
                    <CircularProgress size={18} />
                    <Typography variant="body2" color="text.secondary">
                      Loading custom questions...
                    </Typography>
                  </Stack>
                ) : bankItems.length === 0 ? (
                  <Alert severity="info">
                    No custom questions found for this subject. You can add questions in Question Material → Custom Question Bank, or switch to Verified AI Questions.
                  </Alert>
                ) : (
                  <Stack spacing={1}>
                    {bankItems.map((q) => {
                      const checked = selectedKeys.has(`bank:${q.id}`);
                      return (
                        <Paper
                          key={q.id}
                          variant="outlined"
                          onClick={() =>
                            toggleQuestion({
                              sourceType: "bank",
                              questionId: q.id,
                              questionText: q.questionText,
                              questionType: q.questionType,
                              marks: q.defaultMarks,
                            })
                          }
                          sx={{
                            p: 1.25,
                            borderRadius: 1.5,
                            cursor: "pointer",
                            borderColor: checked ? "primary.main" : undefined,
                            bgcolor: checked ? "action.selected" : undefined,
                          }}
                        >
                          <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Checkbox size="small" checked={checked} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography variant="body2" fontWeight={500}>
                                {q.questionText}
                              </Typography>
                              <Stack direction="row" spacing={0.75} sx={{ mt: 0.5 }}>
                                <Chip
                                  size="small"
                                  variant="outlined"
                                  label={formatQuestionTypeLabel(q.questionType)}
                                  sx={{ height: 20, fontSize: "0.7rem" }}
                                />
                                <Chip
                                  size="small"
                                  label={`${q.defaultMarks} marks`}
                                  sx={{ height: 20, fontSize: "0.7rem" }}
                                />
                              </Stack>
                            </Box>
                          </Stack>
                        </Paper>
                      );
                    })}
                    <TablePagination
                      component="div"
                      count={bankTotal}
                      page={bankPage}
                      rowsPerPage={bankRowsPerPage}
                      onPageChange={(_, p) => setBankPage(p)}
                      onRowsPerPageChange={(e) => {
                        setBankRowsPerPage(parseInt(e.target.value, 10));
                        setBankPage(0);
                      }}
                      rowsPerPageOptions={[10, 20, 50]}
                    />
                  </Stack>
                )}
              </Stack>
            ) : (
              <Stack spacing={1.5}>
                {!aiContext.hasRead ? (
                  <Alert severity="info">
                    AI question bank access is not enabled for your role.
                  </Alert>
                ) : scopedDocIds.length === 0 ? (
                  <Alert severity="info">
                    No AI-processed question materials found for this subject yet.
                  </Alert>
                ) : (
                  <>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                      <TextField
                        select
                        size="small"
                        label="Source document"
                        value={aiDocumentId}
                        onChange={(e) => {
                          setAiDocumentId(e.target.value);
                          setAiPage(0);
                        }}
                        sx={{ minWidth: 220 }}
                      >
                        <MenuItem value="">All documents</MenuItem>
                        {(aiMappings ?? []).map((m) => (
                          <MenuItem key={m.aiDocumentId} value={m.aiDocumentId}>
                            {m.topic}
                          </MenuItem>
                        ))}
                      </TextField>
                      <TextField
                        size="small"
                        label="Search AI questions"
                        value={aiSearch}
                        onChange={(e) => {
                          setAiSearch(e.target.value);
                          setAiPage(0);
                        }}
                        fullWidth
                      />
                    </Stack>
                    {aiError && <Alert severity="error">{aiError}</Alert>}
                    {loadingAi ? (
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
                        <CircularProgress size={18} />
                        <Typography variant="body2" color="text.secondary">
                          Loading verified AI questions...
                        </Typography>
                      </Stack>
                    ) : aiQuestions.length === 0 ? (
                      <Alert severity="info">
                        No verified AI questions found. Verify questions in Question Material → AI Question Bank first.
                      </Alert>
                    ) : (
                      <Stack spacing={1}>
                        {aiQuestions.map((q) => {
                          const checked = selectedKeys.has(`ai:${q.id}`);
                          return (
                            <Paper
                              key={q.id}
                              variant="outlined"
                              onClick={() =>
                                toggleQuestion({
                                  sourceType: "ai",
                                  questionId: q.id,
                                  questionText: q.question,
                                  questionType: q.question_type,
                                  sourceUpdatedAt: q.updated_at,
                                  marks: 1,
                                })
                              }
                              sx={{
                                p: 1.25,
                                borderRadius: 1.5,
                                cursor: "pointer",
                                borderColor: checked ? "primary.main" : undefined,
                                bgcolor: checked ? "action.selected" : undefined,
                              }}
                            >
                              <Stack direction="row" spacing={1} alignItems="flex-start">
                                <Checkbox size="small" checked={checked} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                  <Typography variant="body2" fontWeight={500}>
                                    {q.question}
                                  </Typography>
                                  <Stack direction="row" spacing={0.75} sx={{ mt: 0.5 }}>
                                    <Chip
                                      size="small"
                                      variant="outlined"
                                      label={formatQuestionTypeLabel(q.question_type)}
                                      sx={{ height: 20, fontSize: "0.7rem" }}
                                    />
                                    <Chip
                                      size="small"
                                      color="success"
                                      variant="outlined"
                                      label="Verified AI"
                                      sx={{ height: 20, fontSize: "0.7rem" }}
                                    />
                                  </Stack>
                                </Box>
                              </Stack>
                            </Paper>
                          );
                        })}
                        <TablePagination
                          component="div"
                          count={aiTotal}
                          page={aiPage}
                          rowsPerPage={aiRowsPerPage}
                          onPageChange={(_, p) => setAiPage(p)}
                          onRowsPerPageChange={(e) => {
                            setAiRowsPerPage(parseInt(e.target.value, 10));
                            setAiPage(0);
                          }}
                          rowsPerPageOptions={[10, 20, 50]}
                        />
                      </Stack>
                    )}
                  </>
                )}
              </Stack>
            )}
          </Box>

          {selectedQuestions.length > 0 && (
            <>
              <Divider />
              <Box>
                <Typography variant="subtitle2" fontWeight={600} gutterBottom>
                  Selected Questions ({selectedQuestions.length}) • Total {totalMarks} marks
                </Typography>
                <Stack spacing={1} sx={{ maxHeight: 240, overflowY: "auto", pr: 0.5 }}>
                  {selectedQuestions.map((q, index) => (
                    <Paper
                      key={`${q.sourceType}:${q.questionId}`}
                      variant="outlined"
                      sx={{ p: 1.25, borderRadius: 1.5 }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Typography variant="caption" fontWeight={700} color="text.secondary">
                          {index + 1}.
                        </Typography>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography variant="body2" noWrap>
                            {q.questionText}
                          </Typography>
                          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.25 }}>
                            <Chip
                              size="small"
                              variant="outlined"
                              label={formatQuestionTypeLabel(q.questionType)}
                              sx={{ height: 20, fontSize: "0.7rem" }}
                            />
                            <Chip
                              size="small"
                              label={q.sourceType === "ai" ? "AI" : "Custom"}
                              sx={{ height: 20, fontSize: "0.7rem" }}
                            />
                          </Stack>
                        </Box>
                        <TextField
                          label="Marks"
                          type="number"
                          size="small"
                          value={q.marks}
                          onChange={(e) => updateQuestionMarks(q.sourceType, q.questionId, e.target.value)}
                          inputProps={{ min: 0.25, step: 0.5 }}
                          sx={{ width: 85 }}
                          disabled={submitting}
                        />
                        <IconButton
                          size="small"
                          disabled={index === 0 || submitting}
                          onClick={() => moveQuestion(index, -1)}
                          aria-label="Move up"
                        >
                          <ArrowUpwardOutlined fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          disabled={index === selectedQuestions.length - 1 || submitting}
                          onClick={() => moveQuestion(index, 1)}
                          aria-label="Move down"
                        >
                          <ArrowDownwardOutlined fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          disabled={submitting}
                          onClick={() => removeQuestion(q.sourceType, q.questionId)}
                          aria-label="Remove question"
                        >
                          <CloseOutlined fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </Box>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="outlined"
          disabled={submitting || !assessmentName.trim() || selectedQuestions.length === 0 || selectedTargetKeys.length === 0}
          onClick={() => void handleSubmit(false)}
        >
          Save Draft
        </Button>
        <Button
          variant="contained"
          disabled={
            submitting ||
            !assessmentName.trim() ||
            selectedQuestions.length === 0 ||
            selectedTargetKeys.length === 0
          }
          onClick={() => void handleSubmit(true)}
        >
          {submitting ? "Creating..." : "Create & Publish"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
