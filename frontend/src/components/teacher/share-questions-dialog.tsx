"use client";

import type { ReactElement } from "react";
import {
  Alert,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from "@mui/material";
import type { DeliveryMode, TeacherAssessmentDetail } from "@/lib/assessment-api";
import {
  AssessmentSummaryCard,
  AssessmentWizardActions,
  DeliveryModeSelect,
  OptionalSettingsSection,
  SelectedQuestionsReviewList,
  TargetAudienceSection,
  useAssessmentWizard,
} from "@/components/teacher/assessment-wizard-parts";

export interface BuilderQuestionItem {
  sourceType: "ai" | "bank";
  questionId: string;
  questionText: string;
  questionType: string;
  sourceUpdatedAt?: string;
  marks: number;
}

const STEPS = ["Basic details", "Questions", "Review and share"];

function defaultTitleForMode(mode: DeliveryMode, subjectName?: string): string {
  const suffix =
    mode === "test" ? "Test" : mode === "assignment" ? "Assignment" : "Practice Questions";
  return subjectName ? `${subjectName} — ${suffix}` : suffix;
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
  initialDeliveryMode = "practice",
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
  initialDeliveryMode?: DeliveryMode;
  selectedQuestions: BuilderQuestionItem[];
  onChangeQuestions: (questions: BuilderQuestionItem[]) => void;
  onSuccess: (created: TeacherAssessmentDetail, published: boolean) => void;
}): ReactElement {
  const wizard = useAssessmentWizard({
    open,
    branchId,
    classId,
    subjectId,
    academicSessionId,
    defaultGroupType,
    defaultGroupId,
    initialDeliveryMode,
    initialTitle: defaultTitleForMode(initialDeliveryMode, subjectName),
    questions: selectedQuestions,
    onChangeQuestions,
    onSuccess,
  });

  const handleModeChange = (nextMode: DeliveryMode): void => {
    wizard.setDeliveryMode(nextMode);
    if (nextMode === "test") wizard.setShowAnswers(false);
    if (subjectName) {
      wizard.setTitle(defaultTitleForMode(nextMode, subjectName));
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
      <DialogTitle>Share Questions with Students</DialogTitle>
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
                value={wizard.title}
                onChange={(e) => wizard.setTitle(e.target.value)}
                fullWidth
                required
                disabled={wizard.submitting}
                slotProps={{ htmlInput: { maxLength: 200 } }}
              />
              <DeliveryModeSelect value={wizard.deliveryMode} onChange={handleModeChange} />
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
            <Stack spacing={1.5}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle2" fontWeight={700}>
                  Selected questions ({selectedQuestions.length})
                </Typography>
                {wizard.isGraded && (
                  <Chip size="small" color="primary" label={`Total: ${wizard.totalMarks} marks`} />
                )}
              </Stack>
              {selectedQuestions.length === 0 ? (
                <Alert severity="info">
                  No questions selected. Go back and select at least one question.
                </Alert>
              ) : (
                <SelectedQuestionsReviewList
                  questions={selectedQuestions}
                  isGraded={wizard.isGraded}
                  onMove={wizard.moveQuestion}
                  onRemove={wizard.removeQuestion}
                  onUpdateMarks={wizard.updateQuestionMarks}
                />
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
