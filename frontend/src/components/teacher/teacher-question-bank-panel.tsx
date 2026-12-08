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
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TablePagination,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import ShareOutlined from "@mui/icons-material/ShareOutlined";
import {
  createBankQuestion,
  deleteBankQuestion,
  type BankQuestion,
  type BankQuestionPage,
} from "@/lib/assessment-api";
import { extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

const QUESTION_TYPES = [
  { value: "mcq", label: "Multiple Choice (Single)" },
  { value: "multiple-select", label: "Multiple Select" },
  { value: "true-false", label: "True / False" },
  { value: "numerical", label: "Numerical" },
  { value: "short-answer", label: "Short Answer" },
  { value: "long-answer", label: "Long Answer" },
  { value: "fill-in-the-blanks", label: "Fill in the Blanks" },
];

export function TeacherQuestionBankPanel({
  branchId,
  classId,
  subjectId,
  selectedBankQuestions,
  onSelectionChange,
  onOpenBuilder,
}: {
  branchId: string;
  classId: string;
  subjectId: string | null;
  selectedBankQuestions: BankQuestion[];
  onSelectionChange: (items: BankQuestion[]) => void;
  onOpenBuilder: () => void;
}): ReactElement {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Create form state
  const [questionType, setQuestionType] = useState("mcq");
  const [questionText, setQuestionText] = useState("");
  const [difficultyLevel, setDifficultyLevel] = useState(2);
  const [defaultMarks, setDefaultMarks] = useState("1");
  const [optionsText, setOptionsText] = useState("Option A\nOption B\nOption C\nOption D");
  const [correctAnswer, setCorrectAnswer] = useState("Option A");
  const [explanation, setExplanation] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const sp = new URLSearchParams({
    branchId,
    classId,
    page: String(page + 1),
    pageSize: String(rowsPerPage),
  });
  if (subjectId) sp.set("subjectId", subjectId);
  if (search.trim()) sp.set("search", search.trim());

  const listPath = subjectId ? `question-bank?${sp.toString()}` : null;
  const { data, loading, error, reload } = useApi<BankQuestionPage>(listPath, {
    fallbackError: "Could not load custom question bank.",
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  const toggleSelect = (q: BankQuestion): void => {
    const exists = selectedBankQuestions.some((item) => item.id === q.id);
    onSelectionChange(
      exists
        ? selectedBankQuestions.filter((item) => item.id !== q.id)
        : [...selectedBankQuestions, q],
    );
  };

  const handleCreate = async (): Promise<void> => {
    if (!subjectId || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const isChoice = questionType === "mcq" || questionType === "multiple-select";
      const parsedOptions = isChoice
        ? optionsText
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
        : undefined;
      const parsedCorrectOptions = isChoice
        ? correctAnswer
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean)
        : undefined;

      await createBankQuestion({
        subjectId,
        branchId,
        classId,
        questionText: questionText.trim(),
        questionType,
        difficultyLevel,
        defaultMarks: Number(defaultMarks) || 1,
        options: parsedOptions,
        correctOptions: parsedCorrectOptions,
        correctAnswer: correctAnswer.trim(),
        explanation: explanation.trim() || undefined,
      });

      setCreateOpen(false);
      setQuestionText("");
      setExplanation("");
      reload();
    } catch (err) {
      setFormError(extractErrorMessage(err, "Could not create question."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string): Promise<void> => {
    setBusyId(id);
    setActionError(null);
    try {
      await deleteBankQuestion(id);
      onSelectionChange(selectedBankQuestions.filter((q) => q.id !== id));
      reload();
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not delete question."));
    } finally {
      setBusyId(null);
    }
  };

  if (!subjectId) {
    return (
      <Alert severity="info">Select a subject to view or create custom questions.</Alert>
    );
  }

  return (
    <Stack spacing={2}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        alignItems={{ xs: "stretch", sm: "center" }}
        justifyContent="space-between"
      >
        <TextField
          size="small"
          label="Search custom questions"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
          sx={{ minWidth: { sm: 260 } }}
        />
        <Stack direction="row" spacing={1}>
          {selectedBankQuestions.length > 0 && (
            <Button
              variant="contained"
              color="secondary"
              startIcon={<ShareOutlined />}
              onClick={onOpenBuilder}
            >
              Build Paper ({selectedBankQuestions.length})
            </Button>
          )}
          <Button
            variant="contained"
            startIcon={<AddOutlined />}
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            Add Question
          </Button>
        </Stack>
      </Stack>

      {(error || actionError) && <Alert severity="error">{actionError ?? error}</Alert>}

      {loading ? (
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">
            Loading custom question bank...
          </Typography>
        </Stack>
      ) : items.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            No custom questions yet
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Add teacher-authored questions to mix with AI questions in assignments and tests.
          </Typography>
        </Paper>
      ) : (
        <Stack spacing={1.5}>
          {items.map((q) => {
            const checked = selectedBankQuestions.some((item) => item.id === q.id);
            return (
              <Paper
                key={q.id}
                variant="outlined"
                sx={{
                  p: 2,
                  borderRadius: 2,
                  borderColor: checked ? "primary.main" : "divider",
                }}
              >
                <Stack direction="row" spacing={1.5} alignItems="flex-start">
                  <Checkbox
                    size="small"
                    checked={checked}
                    onChange={() => toggleSelect(q)}
                    inputProps={{ "aria-label": `Select bank question ${q.questionText}` }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 0.75 }}>
                      <Chip size="small" label={q.questionType} color="info" variant="outlined" />
                      <Chip size="small" label={`${q.defaultMarks} marks`} variant="outlined" />
                    </Stack>
                    <Typography variant="body1" fontWeight={600}>
                      {q.questionText}
                    </Typography>
                    {q.options && (
                      <Stack spacing={0.25} sx={{ mt: 0.75, pl: 1.5 }}>
                        {q.options.map((opt) => (
                          <Typography
                            key={opt}
                            variant="body2"
                            color={q.correctOptions.includes(opt) ? "success.dark" : "text.secondary"}
                            fontWeight={q.correctOptions.includes(opt) ? 600 : 400}
                          >
                            • {opt}
                          </Typography>
                        ))}
                      </Stack>
                    )}
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.75 }}>
                      Answer: {q.correctAnswer}
                    </Typography>
                  </Box>
                  <IconButton
                    size="small"
                    color="error"
                    aria-label="Delete custom question"
                    disabled={busyId === q.id}
                    onClick={() => void handleDelete(q.id)}
                  >
                    <DeleteOutline fontSize="small" />
                  </IconButton>
                </Stack>
              </Paper>
            );
          })}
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

      <Dialog open={createOpen} onClose={saving ? undefined : () => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add Custom Question</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {formError && <Alert severity="error">{formError}</Alert>}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <TextField
                select
                label="Question type"
                value={questionType}
                onChange={(e) => setQuestionType(e.target.value)}
                fullWidth
                disabled={saving}
              >
                {QUESTION_TYPES.map((t) => (
                  <MenuItem key={t.value} value={t.value}>
                    {t.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Difficulty"
                value={difficultyLevel}
                onChange={(e) => setDifficultyLevel(Number(e.target.value))}
                sx={{ minWidth: 140 }}
                disabled={saving}
              >
                <MenuItem value={1}>Easy</MenuItem>
                <MenuItem value={2}>Medium</MenuItem>
                <MenuItem value={3}>Hard</MenuItem>
              </TextField>
              <TextField
                label="Default marks"
                type="number"
                value={defaultMarks}
                onChange={(e) => setDefaultMarks(e.target.value)}
                sx={{ minWidth: 120 }}
                inputProps={{ min: 0.25, step: 0.25 }}
                disabled={saving}
              />
            </Stack>

            <TextField
              label="Question text"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              multiline
              minRows={3}
              fullWidth
              required
              disabled={saving}
            />

            {(questionType === "mcq" || questionType === "multiple-select") && (
              <TextField
                label="Options (one per line)"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                multiline
                minRows={3}
                fullWidth
                disabled={saving}
              />
            )}

            <TextField
              label={
                questionType === "multiple-select"
                  ? "Correct options (comma-separated, exact match)"
                  : questionType === "true-false"
                    ? 'Correct answer ("true" or "false")'
                    : "Correct answer"
              }
              value={correctAnswer}
              onChange={(e) => setCorrectAnswer(e.target.value)}
              fullWidth
              required
              disabled={saving}
            />

            <TextField
              label="Explanation (optional)"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              multiline
              minRows={2}
              fullWidth
              disabled={saving}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={saving || !questionText.trim() || !correctAnswer.trim()}
            onClick={() => void handleCreate()}
          >
            {saving ? "Saving..." : "Save Question"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
