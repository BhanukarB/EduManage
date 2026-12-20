"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import {
  DIFFICULTY_OPTIONS,
  editAiQuestion,
  getAiQuestionDetail,
  type DifficultyLevel,
  type EditQuestionPayload,
  type EditQuestionResult,
  type QuestionDto,
} from "@/lib/ai-api";
import { extractErrorMessage } from "@/lib/api";

export function EditQuestionDialog({
  questionId,
  open,
  onClose,
  onSaved,
}: {
  questionId: string | null;
  open: boolean;
  onClose: () => void;
  onSaved: (result: EditQuestionResult, updatedQuestion: QuestionDto) => void;
}): ReactElement {
  const [original, setOriginal] = useState<QuestionDto | null>(null);
  const [settledId, setSettledId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [questionText, setQuestionText] = useState("");
  const [answer, setAnswer] = useState("");
  const [explanation, setExplanation] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("medium");
  const [options, setOptions] = useState<string[]>([]);
  const [correctOptions, setCorrectOptions] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loading = Boolean(open && questionId && settledId !== questionId);

  useEffect(() => {
    if (!open || !questionId) return;
    let active = true;

    void getAiQuestionDetail(questionId)
      .then((detail) => {
        if (!active) return;
        setOriginal(detail);
        setQuestionText(detail.question);
        setAnswer(detail.answer ?? "");
        setExplanation(detail.explanation ?? "");
        setDifficulty((detail.difficulty as DifficultyLevel) || "medium");
        setOptions(Array.isArray(detail.options) ? detail.options : []);
        setCorrectOptions(Array.isArray(detail.correctOptions) ? detail.correctOptions : []);
        setLoadError(null);
        setSaveError(null);
        setSettledId(questionId);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setLoadError(extractErrorMessage(reason, "Could not load question details."));
        setSettledId(questionId);
      });

    return () => {
      active = false;
    };
  }, [open, questionId]);

  const isChoiceQuestion =
    original?.question_type === "mcq" || original?.question_type === "multiple-select";

  const handleOptionChange = (index: number, value: string): void => {
    const prevValue = options[index];
    const nextOptions = options.map((opt, idx) => (idx === index ? value : opt));
    setOptions(nextOptions);
    if (prevValue !== undefined && correctOptions.includes(prevValue)) {
      setCorrectOptions((prev) => prev.map((c) => (c === prevValue ? value : c)));
    }
  };

  const handleToggleCorrect = (option: string): void => {
    if (!option.trim()) return;
    if (original?.question_type === "mcq") {
      setCorrectOptions([option]);
      return;
    }
    setCorrectOptions((prev) =>
      prev.includes(option) ? prev.filter((item) => item !== option) : [...prev, option],
    );
  };

  const handleAddOption = (): void => {
    if (options.length >= 12) return;
    setOptions((prev) => [...prev, ""]);
  };

  const handleRemoveOption = (index: number): void => {
    const removed = options[index];
    setOptions((prev) => prev.filter((_, idx) => idx !== index));
    if (removed !== undefined) {
      setCorrectOptions((prev) => prev.filter((c) => c !== removed));
    }
  };

  const handleSave = async (): Promise<void> => {
    if (!original || !questionId || saving) return;
    setSaveError(null);

    const trimmedQuestion = questionText.trim();
    if (!trimmedQuestion) {
      setSaveError("Question text is required.");
      return;
    }

    const trimmedOptions = options.map((opt) => opt.trim()).filter(Boolean);
    const trimmedCorrect = correctOptions.map((c) => c.trim()).filter(Boolean);

    if (isChoiceQuestion) {
      if (trimmedOptions.length < 2) {
        setSaveError("Choice questions must have at least 2 non-empty options.");
        return;
      }
      if (trimmedCorrect.length === 0) {
        setSaveError("Select at least one correct option.");
        return;
      }
      const optionSet = new Set(trimmedOptions);
      if (trimmedCorrect.some((c) => !optionSet.has(c))) {
        setSaveError("Every correct option must match one of the available options.");
        return;
      }
      if (original.question_type === "mcq" && trimmedCorrect.length !== 1) {
        setSaveError("Single-choice MCQ must have exactly 1 correct option.");
        return;
      }
    }

    const payload: EditQuestionPayload = {};
    if (trimmedQuestion !== original.question) payload.question = trimmedQuestion;
    if (answer.trim() !== (original.answer ?? "")) {
      if (!answer.trim()) {
        setSaveError("Answer cannot be empty.");
        return;
      }
      payload.answer = answer.trim();
    }
    if (explanation.trim() !== (original.explanation ?? "")) {
      payload.explanation = explanation.trim();
    }
    if (difficulty !== original.difficulty) {
      payload.difficulty = difficulty;
    }

    const originalOptions = original.options ?? [];
    if (JSON.stringify(trimmedOptions) !== JSON.stringify(originalOptions)) {
      payload.options = trimmedOptions;
    }
    const originalCorrect = original.correctOptions ?? [];
    if (JSON.stringify(trimmedCorrect) !== JSON.stringify(originalCorrect)) {
      payload.correctOptions = trimmedCorrect;
    }

    if (Object.keys(payload).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      const result = await editAiQuestion(questionId, payload);
      const updatedQuestion: QuestionDto = {
        ...original,
        id: result.id,
        question: trimmedQuestion,
        answer: answer.trim(),
        explanation: explanation.trim(),
        difficulty,
        options: isChoiceQuestion ? trimmedOptions : original.options,
        correctOptions: isChoiceQuestion ? trimmedCorrect : original.correctOptions,
        verification_status: 0,
        visibility: result.copied ? "organisation-private" : original.visibility,
        updated_at: new Date().toISOString(),
      };
      onSaved(result, updatedQuestion);
      onClose();
    } catch (reason: unknown) {
      setSaveError(extractErrorMessage(reason, "Could not update question."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="edit-question-dialog-title"
    >
      <DialogTitle id="edit-question-dialog-title">Edit Question</DialogTitle>
      <DialogContent dividers>
        {loading ? (
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
            <CircularProgress size={20} />
            <Typography variant="body2" color="text.secondary">
              Loading question details...
            </Typography>
          </Stack>
        ) : loadError ? (
          <Alert severity="error">{loadError}</Alert>
        ) : original ? (
          <Stack spacing={2}>
            {original.visibility === "shared" && (
              <Alert severity="info">
                This is a shared question. Saving changes will create an organisation-private copy.
              </Alert>
            )}
            {saveError && <Alert severity="error">{saveError}</Alert>}

            <TextField
              label="Question text"
              multiline
              minRows={2}
              value={questionText}
              onChange={(event) => setQuestionText(event.target.value)}
              fullWidth
              required
            />

            <TextField
              select
              label="Difficulty level"
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as DifficultyLevel)}
              size="small"
              fullWidth
            >
              {DIFFICULTY_OPTIONS.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>
                  {opt.label}
                </MenuItem>
              ))}
            </TextField>

            {isChoiceQuestion && (
              <Box>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  sx={{ mb: 1 }}
                >
                  <Typography variant="subtitle2">
                    Options (check correct {original.question_type === "mcq" ? "option" : "options"})
                  </Typography>
                  <Button
                    size="small"
                    startIcon={<AddOutlined />}
                    disabled={options.length >= 12}
                    onClick={handleAddOption}
                  >
                    Add option
                  </Button>
                </Stack>
                <Stack spacing={1}>
                  {options.map((opt, idx) => {
                    const checked = opt.trim() !== "" && correctOptions.includes(opt);
                    return (
                      <Stack key={`edit-opt-${idx}`} direction="row" spacing={1} alignItems="center">
                        <Checkbox
                          size="small"
                          checked={checked}
                          onChange={() => handleToggleCorrect(opt)}
                          slotProps={{ input: { "aria-label": `Mark option ${idx + 1} as correct` } }}
                        />
                        <TextField
                          size="small"
                          fullWidth
                          placeholder={`Option ${idx + 1}`}
                          value={opt}
                          onChange={(event) => handleOptionChange(idx, event.target.value)}
                        />
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={`Remove option ${idx + 1}`}
                          disabled={options.length <= 2}
                          onClick={() => handleRemoveOption(idx)}
                        >
                          <DeleteOutline fontSize="small" />
                        </IconButton>
                      </Stack>
                    );
                  })}
                </Stack>
              </Box>
            )}

            <TextField
              label="Answer"
              multiline
              minRows={2}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              fullWidth
              required
            />

            <TextField
              label="Explanation"
              multiline
              minRows={2}
              value={explanation}
              onChange={(event) => setExplanation(event.target.value)}
              fullWidth
            />
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={loading || Boolean(loadError) || !original || saving}
          onClick={() => void handleSave()}
        >
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
