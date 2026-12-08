"use client";

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import {
  DIFFICULTY_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  deriveGradeLevelFromClassName,
  generateAiQuestions,
  listAiTopics,
  type AiTopic,
  type DifficultyLevel,
  type QuestionDto,
  type QuestionTypeName,
} from "@/lib/ai-api";
import { useAiDocumentStatus } from "@/lib/use-ai";
import { extractErrorMessage } from "@/lib/api";
import { AiDocumentStatus, mapProcessingStatusCode } from "@/components/ai/ai-document-status";

export interface GenerateDialogDocumentOption {
  id: string;
  label: string;
}

const QUICK_COUNTS = [5, 10, 20, 50] as const;
const LANGUAGE_OPTIONS = [
  { value: "en", label: "English (en)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "es", label: "Spanish (es)" },
  { value: "fr", label: "French (fr)" },
] as const;

export function GenerateQuestionsDialog({
  open,
  onClose,
  documents,
  initialDocumentId,
  lockDocument = false,
  className,
  onImmediateResults,
  onJobStarted,
}: {
  open: boolean;
  onClose: () => void;
  documents: GenerateDialogDocumentOption[];
  initialDocumentId?: string | null;
  lockDocument?: boolean;
  className?: string | null;
  onImmediateResults?: (questions: QuestionDto[], documentId: string) => void;
  onJobStarted?: (jobId: string, documentId: string) => void;
}): ReactElement {
  const defaultDocumentId =
    (initialDocumentId && documents.some((d) => d.id === initialDocumentId)
      ? initialDocumentId
      : documents[0]?.id) ?? "";

  const [selectedDocumentId, setSelectedDocumentId] = useState<string>(defaultDocumentId);
  const [topicScope, setTopicScope] = useState<"entire" | "specific">("entire");
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [questionType, setQuestionType] = useState<QuestionTypeName>("mcq");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("medium");
  const [countInput, setCountInput] = useState<string>("10");
  const [gradeLevel, setGradeLevel] = useState<string>(() =>
    deriveGradeLevelFromClassName(className),
  );
  const [language, setLanguage] = useState<string>("en");
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);

  const [topicsState, setTopicsState] = useState<{
    docId: string | null;
    rows: AiTopic[];
    hasMore: boolean;
    error: string | null;
  }>({ docId: null, rows: [], hasMore: false, error: null });
  const [loadingMoreTopics, setLoadingMoreTopics] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedDocumentId(defaultDocumentId);
    setTopicScope("entire");
    setSelectedTopicIds([]);
    setSubmitError(null);
    idempotencyKeyRef.current = null;
  }, [open, defaultDocumentId]);

  const activeDocumentId =
    lockDocument && initialDocumentId
      ? defaultDocumentId
      : selectedDocumentId && documents.some((d) => d.id === selectedDocumentId)
        ? selectedDocumentId
        : defaultDocumentId;

  // Reset idempotency key when request parameters change intentionally.
  useEffect(() => {
    idempotencyKeyRef.current = null;
  }, [
    activeDocumentId,
    topicScope,
    selectedTopicIds,
    questionType,
    difficulty,
    countInput,
    gradeLevel,
    language,
  ]);

  const {
    status: docStatus,
    loading: statusLoading,
    error: statusError,
  } = useAiDocumentStatus(open && activeDocumentId ? activeDocumentId : null, open);

  useEffect(() => {
    if (!open || !activeDocumentId) return;

    let active = true;
    void listAiTopics({ documentId: activeDocumentId, limit: 100, offset: 0 })
      .then((rows) => {
        if (!active) return;
        setTopicsState({
          docId: activeDocumentId,
          rows,
          hasMore: rows.length === 100,
          error: null,
        });
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setTopicsState({
          docId: activeDocumentId,
          rows: [],
          hasMore: false,
          error: extractErrorMessage(reason, "Could not load document topics."),
        });
      });

    return () => {
      active = false;
    };
  }, [open, activeDocumentId, docStatus?.processingStatus]);

  const topics = topicsState.docId === activeDocumentId ? topicsState.rows : [];
  const hasMoreTopics = topicsState.docId === activeDocumentId ? topicsState.hasMore : false;
  const topicsError = topicsState.docId === activeDocumentId ? topicsState.error : null;
  const topicsLoading =
    Boolean(open && activeDocumentId && topicsState.docId !== activeDocumentId) ||
    loadingMoreTopics;

  const handleLoadMoreTopics = async (): Promise<void> => {
    if (!activeDocumentId || topicsLoading) return;
    setLoadingMoreTopics(true);
    try {
      const more = await listAiTopics({
        documentId: activeDocumentId,
        limit: 100,
        offset: topics.length,
      });
      setTopicsState((prev) => {
        const seen = new Set(prev.rows.map((t) => t.id));
        return {
          docId: activeDocumentId,
          rows: [...prev.rows, ...more.filter((t) => !seen.has(t.id))],
          hasMore: more.length === 100,
          error: null,
        };
      });
    } catch (reason: unknown) {
      setTopicsState((prev) => ({
        ...prev,
        error: extractErrorMessage(reason, "Could not load additional topics."),
      }));
    } finally {
      setLoadingMoreTopics(false);
    }
  };

  const selectedDocument = useMemo(
    () => documents.find((d) => d.id === activeDocumentId) ?? null,
    [documents, activeDocumentId],
  );

  const parsedCount = Number(countInput);
  const countValid = Number.isInteger(parsedCount) && parsedCount >= 1 && parsedCount <= 100;
  const gradeValid = gradeLevel.trim().length >= 1 && gradeLevel.trim().length <= 50;
  const languageValid = language.trim().length >= 2 && language.trim().length <= 20;
  const topicsValid = topicScope === "entire" || selectedTopicIds.length > 0;
  const documentReady =
    docStatus?.processingStatus === 2 && docStatus.generationAvailable === true;

  const canSubmit =
    Boolean(activeDocumentId) &&
    documentReady &&
    countValid &&
    gradeValid &&
    languageValid &&
    topicsValid &&
    !submitting;

  const toggleTopic = (topicId: string): void => {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId],
    );
  };

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit || !activeDocumentId) return;
    setSubmitting(true);
    setSubmitError(null);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    try {
      const response = await generateAiQuestions({
        documentIds: [activeDocumentId],
        topicIds: topicScope === "entire" ? [] : selectedTopicIds,
        questionType,
        difficulty,
        gradeLevel: gradeLevel.trim(),
        language: language.trim().toLowerCase(),
        count: parsedCount,
        idempotencyKey: idempotencyKeyRef.current,
      });

      idempotencyKeyRef.current = null;
      if ("questions" in response) {
        onImmediateResults?.(response.questions, activeDocumentId);
      } else {
        onJobStarted?.(response.jobId, activeDocumentId);
      }
      onClose();
    } catch (reason: unknown) {
      setSubmitError(extractErrorMessage(reason, "Could not submit question generation."));
    } finally {
      setSubmitting(false);
    }
  };

  const processingState = mapProcessingStatusCode(docStatus?.processingStatus);

  return (
    <Dialog
      open={open}
      onClose={() => !submitting && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="generate-questions-dialog-title"
    >
      <DialogTitle id="generate-questions-dialog-title">
        <Stack direction="row" spacing={1} alignItems="center">
          <AutoAwesomeOutlined color="primary" />
          <span>Generate AI Questions</span>
        </Stack>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {submitError && <Alert severity="error">{submitError}</Alert>}
          {statusError && <Alert severity="error">{statusError}</Alert>}

          {documents.length === 0 ? (
            <Alert severity="info">
              No AI-processed study materials are available in this class and subject context yet.
            </Alert>
          ) : !lockDocument && documents.length > 1 ? (
            <TextField
              select
              label="Study material"
              value={activeDocumentId}
              onChange={(event) => {
                setSelectedDocumentId(event.target.value);
                setSelectedTopicIds([]);
              }}
              fullWidth
              size="small"
            >
              {documents.map((doc) => (
                <MenuItem key={doc.id} value={doc.id}>
                  {doc.label}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <Box
              sx={{
                p: 1.5,
                borderRadius: 1.5,
                bgcolor: "action.hover",
                border: "1px solid",
                borderColor: "divider",
              }}
            >
              <Typography variant="caption" color="text.secondary">
                Study material
              </Typography>
              <Typography variant="subtitle2">
                {selectedDocument?.label ?? docStatus?.fileName ?? "Selected document"}
              </Typography>
            </Box>
          )}

          {activeDocumentId && (
            <Stack
              direction="row"
              spacing={1.5}
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" color="text.secondary">
                  Notes status:
                </Typography>
                {statusLoading && !docStatus ? (
                  <CircularProgress size={16} />
                ) : (
                  <AiDocumentStatus state={processingState} progress={docStatus?.progress} />
                )}
              </Stack>
              {docStatus && docStatus.totalQuestions > 0 && (
                <Typography variant="caption" color="text.secondary">
                  {docStatus.totalQuestions} saved{" "}
                  {docStatus.totalQuestions === 1 ? "question" : "questions"}
                </Typography>
              )}
            </Stack>
          )}

          {docStatus && !documentReady && (
            <Alert severity="warning">
              {docStatus.processingStatus === 3
                ? "We could not read this file. Try uploading a clearer PDF or document."
                : docStatus.processingStatus !== 2
                  ? "Reading your notes for AI. You can generate questions as soon as this finishes."
                  : "You do not have permission to generate questions for these notes."}
            </Alert>
          )}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
              Topic selection
            </Typography>
            <RadioGroup
              row
              value={topicScope}
              onChange={(event) => {
                const next = event.target.value as "entire" | "specific";
                setTopicScope(next);
                if (next === "entire") setSelectedTopicIds([]);
              }}
            >
              <FormControlLabel value="entire" control={<Radio size="small" />} label="Entire document" />
              <FormControlLabel
                value="specific"
                control={<Radio size="small" />}
                label="Specific topics"
                disabled={topics.length === 0 && !topicsLoading}
              />
            </RadioGroup>

            {topicScope === "specific" && (
              <Box
                sx={{
                  mt: 1,
                  p: 1.5,
                  border: "1px solid",
                  borderColor: "divider",
                  borderRadius: 1.5,
                  maxHeight: 180,
                  overflowY: "auto",
                }}
              >
                {topicsError && <Alert severity="error" sx={{ mb: 1 }}>{topicsError}</Alert>}
                {topicsLoading && topics.length === 0 ? (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={16} />
                    <Typography variant="body2" color="text.secondary">
                      Loading extracted topics...
                    </Typography>
                  </Stack>
                ) : topics.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No extracted topics found for this document.
                  </Typography>
                ) : (
                  <Stack spacing={0.5}>
                    {topics.map((topic) => (
                      <FormControlLabel
                        key={topic.id}
                        control={
                          <Checkbox
                            size="small"
                            checked={selectedTopicIds.includes(topic.id)}
                            onChange={() => toggleTopic(topic.id)}
                          />
                        }
                        label={<Typography variant="body2">{topic.name}</Typography>}
                      />
                    ))}
                    {hasMoreTopics && (
                      <Button
                        size="small"
                        onClick={() => void handleLoadMoreTopics()}
                        disabled={topicsLoading}
                      >
                        {topicsLoading ? "Loading..." : "Load more topics"}
                      </Button>
                    )}
                  </Stack>
                )}
              </Box>
            )}
          </Box>

          <TextField
            select
            label="Question type"
            value={questionType}
            onChange={(event) => setQuestionType(event.target.value as QuestionTypeName)}
            fullWidth
            size="small"
          >
            {QUESTION_TYPE_OPTIONS.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>

          <Box>
            <TextField
              type="number"
              label="Number of questions"
              value={countInput}
              onChange={(event) => setCountInput(event.target.value)}
              slotProps={{ htmlInput: { min: 1, max: 100, step: 1 } }}
              error={countInput !== "" && !countValid}
              helperText="Choose a preset or enter 1 to 100."
              fullWidth
              size="small"
            />
            <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
              {QUICK_COUNTS.map((preset) => (
                <Chip
                  key={preset}
                  label={`${preset} questions`}
                  size="small"
                  clickable
                  color={parsedCount === preset ? "primary" : "default"}
                  variant={parsedCount === preset ? "filled" : "outlined"}
                  onClick={() => setCountInput(String(preset))}
                />
              ))}
            </Stack>
          </Box>

          <Box>
            <Button
              size="small"
              variant="text"
              endIcon={
                <ExpandMoreOutlined
                  sx={{
                    transform: moreOptionsOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 200ms ease",
                  }}
                />
              }
              onClick={() => setMoreOptionsOpen((prev) => !prev)}
            >
              {moreOptionsOpen ? "Hide More Options" : "More Options (Difficulty, Grade, Language)"}
            </Button>
            <Collapse in={!gradeValid || moreOptionsOpen} timeout="auto">
              <Stack spacing={2} sx={{ pt: 1.5 }}>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                  <TextField
                    select
                    label="Difficulty"
                    value={difficulty}
                    onChange={(event) => setDifficulty(event.target.value as DifficultyLevel)}
                    fullWidth
                    size="small"
                  >
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </MenuItem>
                    ))}
                  </TextField>

                  <TextField
                    select
                    label="Language"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                    fullWidth
                    size="small"
                  >
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <MenuItem key={lang.value} value={lang.value}>
                        {lang.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Stack>

                <TextField
                  label="Class / Grade level"
                  placeholder="e.g. 10"
                  value={gradeLevel}
                  onChange={(event) => setGradeLevel(event.target.value)}
                  error={gradeLevel !== "" && !gradeValid}
                  helperText={className ? `Auto-filled from ${className}` : "Enter grade level (e.g. 10)"}
                  fullWidth
                  size="small"
                  required
                />
              </Stack>
            </Collapse>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeOutlined />}
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
        >
          {submitting ? "Submitting..." : "Generate questions"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
