"use client";

import { useMemo, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  MenuItem,
  Paper,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Tab,
  TablePagination,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import {
  formatQuestionTypeLabel,
  type StudyMaterialAiDocumentMapping,
} from "@/lib/ai-api";
import { useAiContext, useAiQuestions } from "@/lib/use-ai";
import { useRegisterUnsavedChanges } from "@/lib/active-context";
import type { BankQuestionPage, TeacherAssessmentDetail } from "@/lib/assessment-api";
import { useApi } from "@/lib/use-api";
import type { BuilderQuestionItem } from "@/components/teacher/share-questions-dialog";
import {
  AssessmentSummaryCard,
  AssessmentWizardActions,
  DeliveryModeSelect,
  OptionalSettingsSection,
  SelectedQuestionsReviewList,
  TargetAudienceSection,
  useAssessmentWizard,
} from "@/components/teacher/assessment-wizard-parts";

const STEPS = ["Basic details", "Select or add questions", "Review and share"];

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
  const [selectedQuestions, setSelectedQuestions] = useState<BuilderQuestionItem[]>([]);
  const [sourceTab, setSourceTab] = useState<"custom" | "ai">("custom");

  // My Questions search & pagination
  const [bankSearch, setBankSearch] = useState("");
  const [bankPage, setBankPage] = useState(0);
  const [bankRowsPerPage, setBankRowsPerPage] = useState(10);

  // AI Questions filter & pagination
  const [aiDocumentId, setAiDocumentId] = useState("");
  const [aiSearch, setAiSearch] = useState("");
  const [aiPage, setAiPage] = useState(0);
  const [aiRowsPerPage, setAiRowsPerPage] = useState(10);

  const wizard = useAssessmentWizard({
    open,
    branchId,
    classId,
    subjectId,
    academicSessionId,
    defaultGroupType,
    defaultGroupId,
    initialDeliveryMode: "test",
    questions: selectedQuestions,
    onChangeQuestions: setSelectedQuestions,
    onSuccess,
  });
  useRegisterUnsavedChanges(
    open && (selectedQuestions.length > 0 || wizard.title.trim().length > 0 || wizard.step > 0),
    "assessment builder",
  );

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
    fallbackError: "Could not load your questions.",
  });

  const aiDocsSp = new URLSearchParams({ materialType: "1" });
  if (subjectId) aiDocsSp.set("subjectId", subjectId);
  const aiDocsPath =
    open && branchId && classId
      ? `organisations/branches/${branchId}/classes/${classId}/study-materials/ai-documents?${aiDocsSp.toString()}`
      : null;
  const { data: aiMappings } = useApi<StudyMaterialAiDocumentMapping[]>(aiDocsPath, {
    fallbackError: "Could not load AI documents.",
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

  const canGoNext =
    wizard.step === 0
      ? Boolean(wizard.title.trim())
      : wizard.step === 1
        ? selectedQuestions.length > 0
        : true;

  return (
    <Dialog open={open} onClose={wizard.submitting ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Create a Test or Assignment</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          <Stepper activeStep={wizard.step} alternativeLabel>
            {STEPS.map((label) => (
              <Step key={label}>
                <StepLabel>{label}</StepLabel>
              </Step>
            ))}
          </Stepper>

          {wizard.submitError && <Alert severity="error">{wizard.submitError}</Alert>}

          {wizard.step === 0 && (
            <Stack spacing={2}>
              <TextField
                label="Title"
                placeholder="e.g. Chapter 3 Unit Test"
                value={wizard.title}
                onChange={(e) => wizard.setTitle(e.target.value)}
                fullWidth
                required
                disabled={wizard.submitting}
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
              <DeliveryModeSelect
                value={wizard.deliveryMode}
                onChange={(nextMode) => {
                  wizard.setDeliveryMode(nextMode);
                  if (nextMode === "test") wizard.setShowAnswers(false);
                }}
              />
              <OptionalSettingsSection
                deliveryMode={wizard.deliveryMode}
                description={wizard.description}
                onDescriptionChange={wizard.setDescription}
                showAnswers={wizard.showAnswers}
                onShowAnswersChange={wizard.setShowAnswers}
                passingMarks={wizard.passingMarks}
                onPassingMarksChange={wizard.setPassingMarks}
                durationMinutes={wizard.durationMinutes}
                onDurationMinutesChange={wizard.setDurationMinutes}
                maxAttempts={wizard.maxAttempts}
                onMaxAttemptsChange={wizard.setMaxAttempts}
                startTime={wizard.startTime}
                onStartTimeChange={wizard.setStartTime}
                endTime={wizard.endTime}
                onEndTimeChange={wizard.setEndTime}
              />
            </Stack>
          )}

          {wizard.step === 1 && (
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <Typography variant="subtitle2" fontWeight={700}>
                  Pick questions ({selectedQuestions.length} selected)
                </Typography>
                {wizard.isGraded && selectedQuestions.length > 0 && (
                  <Chip size="small" color="primary" label={`Total: ${wizard.totalMarks} marks`} />
                )}
              </Stack>

              <Tabs
                value={sourceTab}
                onChange={(_, v: "custom" | "ai") => setSourceTab(v)}
                sx={{ borderBottom: 1, borderColor: "divider" }}
              >
                <Tab label="My Questions" value="custom" />
                <Tab label="AI Questions" value="ai" />
              </Tabs>

              {sourceTab === "custom" ? (
                <Stack spacing={1.5}>
                  <TextField
                    size="small"
                    label="Search my questions"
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
                        Loading questions...
                      </Typography>
                    </Stack>
                  ) : !bankData?.items.length ? (
                    <Alert severity="info">
                      No questions found in My Questions for this subject.
                    </Alert>
                  ) : (
                    <>
                      <Stack spacing={1} sx={{ maxHeight: 260, overflowY: "auto" }}>
                        {bankData.items.map((q) => {
                          const key = `bank:${q.id}`;
                          const checked = selectedKeys.has(key);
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
                                  sourceUpdatedAt: q.updatedAt,
                                  marks: q.defaultMarks ?? 1,
                                })
                              }
                              sx={{
                                p: 1.5,
                                borderRadius: 2,
                                cursor: "pointer",
                                bgcolor: checked ? "action.selected" : undefined,
                              }}
                            >
                              <Stack direction="row" spacing={1.5} alignItems="flex-start">
                                <Checkbox checked={checked} size="small" sx={{ p: 0.25 }} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                  <Typography variant="body2" fontWeight={600}>
                                    {q.questionText}
                                  </Typography>
                                  <Stack direction="row" spacing={0.75} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
                                    <Chip size="small" label={formatQuestionTypeLabel(q.questionType)} />
                                    <Chip size="small" variant="outlined" label={`${q.defaultMarks ?? 1} marks`} />
                                  </Stack>
                                </Box>
                              </Stack>
                            </Paper>
                          );
                        })}
                      </Stack>
                      <TablePagination
                        component="div"
                        count={bankData.total}
                        page={bankPage}
                        rowsPerPage={bankRowsPerPage}
                        onPageChange={(_, p) => setBankPage(p)}
                        onRowsPerPageChange={(e) => {
                          setBankRowsPerPage(Number(e.target.value));
                          setBankPage(0);
                        }}
                      />
                    </>
                  )}
                </Stack>
              ) : (
                <Stack spacing={1.5}>
                  {!aiContext.hasRead ? (
                    <Alert severity="info">You do not have permission to view AI Questions.</Alert>
                  ) : scopedDocIds.length === 0 ? (
                    <Alert severity="info">
                      No AI-processed study notes are available for this subject yet.
                    </Alert>
                  ) : (
                    <>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                        {(aiMappings?.length ?? 0) > 1 && (
                          <TextField
                            select
                            size="small"
                            label="Study notes"
                            value={aiDocumentId}
                            onChange={(e) => {
                              setAiDocumentId(e.target.value);
                              setAiPage(0);
                            }}
                            sx={{ minWidth: { sm: 220 } }}
                          >
                            <MenuItem value="">All study notes</MenuItem>
                            {aiMappings?.map((m) => (
                              <MenuItem key={m.aiDocumentId} value={m.aiDocumentId}>
                                {m.topic}
                              </MenuItem>
                            ))}
                          </TextField>
                        )}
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
                            Loading AI questions...
                          </Typography>
                        </Stack>
                      ) : aiQuestions.length === 0 ? (
                        <Alert severity="info">
                          No verified AI questions found. Verify questions in AI Questions first.
                        </Alert>
                      ) : (
                        <>
                          <Stack spacing={1} sx={{ maxHeight: 260, overflowY: "auto" }}>
                            {aiQuestions.map((q) => {
                              const key = `ai:${q.id}`;
                              const checked = selectedKeys.has(key);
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
                                    p: 1.5,
                                    borderRadius: 2,
                                    cursor: "pointer",
                                    bgcolor: checked ? "action.selected" : undefined,
                                  }}
                                >
                                  <Stack direction="row" spacing={1.5} alignItems="flex-start">
                                    <Checkbox checked={checked} size="small" sx={{ p: 0.25 }} />
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                      <Typography variant="body2" fontWeight={600}>
                                        {q.question}
                                      </Typography>
                                      <Stack direction="row" spacing={0.75} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
                                        <Chip size="small" label={formatQuestionTypeLabel(q.question_type)} />
                                        {q.difficulty && <Chip size="small" variant="outlined" label={q.difficulty} />}
                                      </Stack>
                                    </Box>
                                  </Stack>
                                </Paper>
                              );
                            })}
                          </Stack>
                          <TablePagination
                            component="div"
                            count={aiTotal}
                            page={aiPage}
                            rowsPerPage={aiRowsPerPage}
                            onPageChange={(_, p) => setAiPage(p)}
                            onRowsPerPageChange={(e) => {
                              setAiRowsPerPage(Number(e.target.value));
                              setAiPage(0);
                            }}
                          />
                        </>
                      )}
                    </>
                  )}
                </Stack>
              )}
            </Stack>
          )}

          {wizard.step === 2 && (
            <Stack spacing={2}>
              <AssessmentSummaryCard
                title={wizard.title}
                deliveryMode={wizard.deliveryMode}
                questionCount={selectedQuestions.length}
                totalMarks={wizard.totalMarks}
                durationMinutes={wizard.durationMinutes}
              />
              <SelectedQuestionsReviewList
                questions={selectedQuestions}
                isGraded={wizard.isGraded}
                onMove={wizard.moveQuestion}
                onRemove={wizard.removeQuestion}
                onUpdateMarks={wizard.updateQuestionMarks}
              />
              <TargetAudienceSection
                targets={wizard.targets}
                selectedTargetKeys={wizard.selectedTargetKeys}
                onToggleTarget={wizard.toggleTarget}
                loading={wizard.loadingTargets}
                error={wizard.targetsError}
                startTime={wizard.startTime}
                endTime={wizard.endTime}
                deliveryMode={wizard.deliveryMode}
              />
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <AssessmentWizardActions
        step={wizard.step}
        canGoNext={canGoNext}
        submitting={wizard.submitting}
        canSubmit={selectedQuestions.length > 0 && Boolean(wizard.title.trim())}
        canPublish={wizard.selectedTargetKeys.length > 0}
        onCancel={onClose}
        onBack={() => wizard.setStep((s) => s - 1)}
        onNext={() => wizard.setStep((s) => s + 1)}
        onSaveDraft={() => void wizard.handleSubmit(false)}
        onPublish={() => void wizard.handleSubmit(true)}
      />
    </Dialog>
  );
}
