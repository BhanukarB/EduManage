"use client";

import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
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
  Paper,
  Skeleton,
  Stack,
  TablePagination,
  Typography,
} from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import ShareOutlined from "@mui/icons-material/ShareOutlined";
import {
  getAiDocumentDetail,
  listAiTopics,
  verifyAiQuestion,
  type AiJobDto,
  type AiTopic,
  type EditQuestionResult,
  type QuestionDto,
} from "@/lib/ai-api";
import { useAiContext, useAiJobPolling, useAiQuestions } from "@/lib/use-ai";
import { extractErrorMessage } from "@/lib/api";
import { AiQuestionCard } from "@/components/ai/ai-question-card";
import { EditQuestionDialog } from "@/components/ai/edit-question-dialog";
import {
  GenerateQuestionsDialog,
  type GenerateDialogDocumentOption,
} from "@/components/ai/generate-questions-dialog";
import {
  QuestionBankFilters,
  type QuestionBankFilterValues,
} from "@/components/ai/question-bank-filters";
import { QuestionGenerationProgress } from "@/components/ai/question-generation-progress";

export interface ScopedAiDocument {
  id: string;
  label: string;
  processingStatus?: number;
}

export function AiQuestionBank({
  scopedDocuments,
  initialDocumentId,
  className,
  activeJobId,
  activeJobDocumentId,
  onJobStarted,
  onJobCleared,
  onDocumentStatsChanged,
  selectionEnabled = false,
  selectedQuestions = [],
  onSelectionChange,
  onShareSelected,
  onCreateTestSelected,
}: {
  scopedDocuments: ScopedAiDocument[];
  initialDocumentId?: string | null;
  className?: string | null;
  activeJobId?: string | null;
  activeJobDocumentId?: string | null;
  onJobStarted?: (jobId: string, documentId: string) => void;
  onJobCleared?: () => void;
  onDocumentStatsChanged?: (documentId: string) => void;
  selectionEnabled?: boolean;
  selectedQuestions?: QuestionDto[];
  onSelectionChange?: (questions: QuestionDto[]) => void;
  onShareSelected?: () => void;
  onCreateTestSelected?: () => void;
}): ReactElement {
  const aiContext = useAiContext();
  const [filters, setFilters] = useState<QuestionBankFilterValues>({
    documentId: initialDocumentId ?? "",
    topicId: "",
    questionType: "",
    difficulty: "",
    verificationStatus: "",
    keyword: "",
  });
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [topics, setTopics] = useState<AiTopic[]>([]);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [busyQuestionId, setBusyQuestionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [immediateQuestions, setImmediateQuestions] = useState<QuestionDto[] | null>(null);

  const [localJobId, setLocalJobId] = useState<string | null>(null);
  const [localJobDocId, setLocalJobDocId] = useState<string | null>(null);

  const effectiveJobId = activeJobId ?? localJobId;
  const effectiveJobDocId = activeJobDocumentId ?? localJobDocId;

  const [sourceViewer, setSourceViewer] = useState<{
    title: string;
    pageNumber: number;
    url: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (initialDocumentId !== undefined) {
      setFilters((prev) => ({
        ...prev,
        documentId: initialDocumentId ?? "",
        topicId: "",
      }));
      setPage(0);
    }
  }, [initialDocumentId]);

  useEffect(() => {
    if (!aiContext.hasRead) {
      setTopics([]);
      return;
    }
    let active = true;
    void listAiTopics({
      documentId: filters.documentId || undefined,
      limit: 100,
      offset: 0,
    })
      .then((rows) => {
        if (active) setTopics(rows);
      })
      .catch(() => {
        if (active) setTopics([]);
      });
    return () => {
      active = false;
    };
  }, [aiContext.hasRead, filters.documentId]);

  const scopedDocIdsList = useMemo(
    () => scopedDocuments.map((doc) => doc.id),
    [scopedDocuments],
  );

  const queryEnabled =
    !aiContext.loading &&
    aiContext.hasRead &&
    (Boolean(filters.documentId) || scopedDocIdsList.length > 0);

  const {
    questions,
    total,
    loading,
    error: listError,
    errorStatus,
    reload,
    updateQuestion,
  } = useAiQuestions(
    {
      documentId: filters.documentId || undefined,
      documentIds: filters.documentId ? undefined : scopedDocIdsList,
      topicId: filters.topicId || undefined,
      questionType: filters.questionType || undefined,
      difficulty: filters.difficulty || undefined,
      verificationStatus:
        filters.verificationStatus !== ""
          ? (Number(filters.verificationStatus) as 0 | 1 | 2)
          : undefined,
      keyword: filters.keyword || undefined,
      limit: rowsPerPage,
      offset: page * rowsPerPage,
    },
    queryEnabled,
  );

  const handleJobCompleted = useCallback(
    (completedJob: AiJobDto): void => {
      const ids = Array.isArray(completedJob.result?.questionIds)
        ? completedJob.result.questionIds
        : [];
      setHighlightedIds(ids);
      if (effectiveJobDocId) {
        onDocumentStatsChanged?.(effectiveJobDocId);
      }
      reload();
    },
    [effectiveJobDocId, onDocumentStatsChanged, reload],
  );

  const jobPolling = useAiJobPolling(effectiveJobId, handleJobCompleted);

  const readyDocuments: GenerateDialogDocumentOption[] = useMemo(
    () =>
      scopedDocuments
        .filter((doc) => doc.processingStatus === undefined || doc.processingStatus === 2)
        .map((doc) => ({ id: doc.id, label: doc.label })),
    [scopedDocuments],
  );

  const visibleQuestions = questions;

  const handleFiltersChange = (next: QuestionBankFilterValues): void => {
    setFilters(next);
    setPage(0);
    setHighlightedIds([]);
  };

  const handleVerify = async (question: QuestionDto, status: 1 | 2): Promise<void> => {
    setBusyQuestionId(question.id);
    setActionError(null);
    setNotice(null);
    try {
      await verifyAiQuestion(question.id, status);
      setNotice(status === 1 ? "Question verified." : "Question rejected.");
      const docIds = new Set(question.sources.map((src) => src.documentId));
      for (const docId of docIds) {
        onDocumentStatsChanged?.(docId);
      }

      const shouldKeepInList =
        status === 1
          ? filters.verificationStatus === "" || filters.verificationStatus === "1"
          : filters.verificationStatus === "2";

      if (status === 2 && onSelectionChange && selectedQuestions.some((q) => q.id === question.id)) {
        onSelectionChange(selectedQuestions.filter((q) => q.id !== question.id));
      }

      updateQuestion(question.id, (current) =>
        shouldKeepInList
          ? {
              ...current,
              verification_status: status,
              updated_at: new Date().toISOString(),
            }
          : null,
      );

      if (!shouldKeepInList && questions.length === 1 && page > 0) {
        setPage((prev) => prev - 1);
      }
    } catch (reason: unknown) {
      setActionError(extractErrorMessage(reason, "Could not update verification status."));
    } finally {
      setBusyQuestionId(null);
    }
  };

  const handleEditSaved = (result: EditQuestionResult, updatedQuestion: QuestionDto): void => {
    setNotice(
      result.copied
        ? "Saved as an organisation-private copy of the shared question."
        : "Question updated.",
    );
    setHighlightedIds([result.id]);
    if (result.copied) {
      reload();
      return;
    }

    const matchesVerificationFilter =
      filters.verificationStatus === "" || filters.verificationStatus === "0";
    const matchesDifficultyFilter =
      !filters.difficulty || filters.difficulty === updatedQuestion.difficulty;
    const matchesCurrentFilters = matchesVerificationFilter && matchesDifficultyFilter;

    if (onSelectionChange && selectedQuestions.some((q) => q.id === updatedQuestion.id)) {
      onSelectionChange(selectedQuestions.filter((q) => q.id !== updatedQuestion.id));
    }

    updateQuestion(updatedQuestion.id, () =>
      matchesCurrentFilters ? updatedQuestion : null,
    );
    if (!matchesCurrentFilters && questions.length === 1 && page > 0) {
      setPage((prev) => prev - 1);
    }

    const docIds = new Set(updatedQuestion.sources.map((src) => src.documentId));
    for (const docId of docIds) {
      onDocumentStatsChanged?.(docId);
    }
  };

  const handleOpenSource = async (
    documentId: string,
    documentName: string,
    pageNumber: number,
  ): Promise<void> => {
    setSourceViewer({
      title: `${documentName} · Page ${pageNumber}`,
      pageNumber,
      url: null,
      loading: true,
      error: null,
    });
    try {
      const detail = await getAiDocumentDetail(documentId);
      if (!detail.url) {
        setSourceViewer((prev) =>
          prev ? { ...prev, loading: false, error: "Document preview URL is unavailable." } : null,
        );
        return;
      }
      const urlWithPage =
        pageNumber > 0 && !detail.url.includes("#")
          ? `${detail.url}#page=${pageNumber}`
          : detail.url;
      setSourceViewer((prev) =>
        prev ? { ...prev, url: urlWithPage, loading: false } : null,
      );
    } catch (reason: unknown) {
      setSourceViewer((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: extractErrorMessage(reason, "Could not open source document."),
            }
          : null,
      );
    }
  };

  if (aiContext.loading) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rounded" height={48} />
        <Skeleton variant="rounded" height={88} />
        <Skeleton variant="rounded" height={160} />
      </Stack>
    );
  }

  if (aiContext.permissionDenied || !aiContext.hasRead) {
    return (
      <Alert severity="warning">
        You do not have permission (`ai_read`) to view the AI Question Bank in this role.
      </Alert>
    );
  }

  if (aiContext.error) {
    return (
      <Alert
        severity="error"
        action={
          <Button size="small" onClick={aiContext.reload}>
            Retry
          </Button>
        }
      >
        {aiContext.error}
      </Alert>
    );
  }

  const jobDocLabel = effectiveJobDocId
    ? scopedDocuments.find((d) => d.id === effectiveJobDocId)?.label
    : undefined;

  return (
    <Stack spacing={2.5}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        alignItems={{ sm: "center" }}
        justifyContent="space-between"
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography variant="h5" component="h2" fontWeight={700}>
            Question Bank
          </Typography>
          <Chip
            size="small"
            label={`${total} ${total === 1 ? "question" : "questions"}`}
            sx={{ bgcolor: "rgba(27, 67, 112, 0.08)", color: "primary.main" }}
          />
        </Stack>

        {aiContext.hasManage && (
          <Button
            variant="contained"
            startIcon={<AutoAwesomeOutlined />}
            disabled={readyDocuments.length === 0}
            onClick={() => setGenerateOpen(true)}
          >
            Generate questions
          </Button>
        )}
      </Stack>

      {actionError && <Alert severity="error">{actionError}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {immediateQuestions && (
        <Alert
          severity="success"
          onClose={() => setImmediateQuestions(null)}
        >
          Found {immediateQuestions.length} matching{" "}
          {immediateQuestions.length === 1 ? "question" : "questions"} from the bank.
        </Alert>
      )}

      <QuestionGenerationProgress
        job={jobPolling.job}
        polling={jobPolling.polling}
        retrying={jobPolling.retrying}
        error={jobPolling.error}
        documentLabel={jobDocLabel}
        onRetry={() => void jobPolling.retry()}
        onDismiss={() => {
          setLocalJobId(null);
          setLocalJobDocId(null);
          onJobCleared?.();
        }}
        onViewResults={(ids) => {
          setHighlightedIds(ids);
          if (effectiveJobDocId) {
            setFilters((prev) => ({ ...prev, documentId: effectiveJobDocId }));
            setPage(0);
          }
        }}
      />

      <QuestionBankFilters
        filters={filters}
        documents={scopedDocuments.map((d) => ({ id: d.id, label: d.label }))}
        topics={topics}
        onChange={handleFiltersChange}
      />

      {selectionEnabled && (
        <Paper
          variant="outlined"
          sx={{
            p: 1.5,
            borderRadius: 2,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
            bgcolor: selectedQuestions.length > 0 ? "rgba(27, 67, 112, 0.04)" : "background.paper",
            borderColor: selectedQuestions.length > 0 ? "primary.main" : "divider",
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip
              size="small"
              color={selectedQuestions.length > 0 ? "primary" : "default"}
              label={`${selectedQuestions.length} selected`}
            />
            <Typography variant="body2" color="text.secondary">
              {selectedQuestions.length > 0
                ? "Verified questions ready to share with students."
                : "Select verified questions (across pages if needed) to share as a practice set."}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {visibleQuestions.some((q) => q.verification_status === 1) && (
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  if (!onSelectionChange) return;
                  const existingIds = new Set(selectedQuestions.map((q) => q.id));
                  const additions = visibleQuestions.filter(
                    (q) => q.verification_status === 1 && !existingIds.has(q.id),
                  );
                  if (additions.length > 0) {
                    onSelectionChange([...selectedQuestions, ...additions]);
                  }
                }}
              >
                Select verified on page
              </Button>
            )}
            {selectedQuestions.length > 0 && (
              <>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    onSelectionChange?.([]);
                    setNotice("Questions saved in AI Questions for later.");
                  }}
                >
                  Save for Later
                </Button>
                {onCreateTestSelected && (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={onCreateTestSelected}
                  >
                    Create a Test ({selectedQuestions.length})
                  </Button>
                )}
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<ShareOutlined />}
                  onClick={onShareSelected}
                >
                  Share for Practice ({selectedQuestions.length})
                </Button>
              </>
            )}
          </Stack>
        </Paper>
      )}

      {scopedDocuments.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            No study notes ready for AI yet
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Upload study notes in this class and subject, then click Process with AI to generate questions.
          </Typography>
        </Paper>
      ) : listError ? (
        <Alert
          severity={errorStatus === 429 ? "warning" : "error"}
          action={
            <Button size="small" onClick={reload}>
              Retry
            </Button>
          }
        >
          {listError}
        </Alert>
      ) : loading ? (
        <Stack spacing={2}>
          <Skeleton variant="rounded" height={140} />
          <Skeleton variant="rounded" height={140} />
          <Skeleton variant="rounded" height={140} />
        </Stack>
      ) : visibleQuestions.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: 2 }}>
          <Typography variant="subtitle1" fontWeight={600} gutterBottom>
            No questions generated yet
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Adjust your filters or generate new questions from a ready study material.
          </Typography>
          {aiContext.hasManage && readyDocuments.length > 0 && (
            <Button
              variant="outlined"
              startIcon={<AutoAwesomeOutlined />}
              onClick={() => setGenerateOpen(true)}
            >
              Generate questions
            </Button>
          )}
        </Paper>
      ) : (
        <Stack spacing={2}>
          {visibleQuestions.map((question, idx) => (
            <AiQuestionCard
              key={question.id}
              question={question}
              indexNumber={page * rowsPerPage + idx + 1}
              highlighted={highlightedIds.includes(question.id)}
              selectable={selectionEnabled}
              selected={selectedQuestions.some((q) => q.id === question.id)}
              selectionDisabled={question.verification_status !== 1}
              selectionDisabledReason={
                question.verification_status === 2
                  ? "Rejected questions cannot be shared"
                  : "Verify this question before sharing with students"
              }
              onToggleSelect={(target) => {
                if (!onSelectionChange) return;
                const exists = selectedQuestions.some((q) => q.id === target.id);
                onSelectionChange(
                  exists
                    ? selectedQuestions.filter((q) => q.id !== target.id)
                    : [...selectedQuestions, target],
                );
              }}
              canManage={aiContext.hasManage}
              canVerify={aiContext.hasVerify}
              busy={busyQuestionId === question.id}
              onEdit={(item) => setEditingQuestionId(item.id)}
              onVerify={(item) => void handleVerify(item, 1)}
              onReject={(item) => void handleVerify(item, 2)}
              onOpenSource={(docId, docName, pageNumber) =>
                void handleOpenSource(docId, docName, pageNumber)
              }
            />
          ))}

          <TablePagination
            component="div"
            count={total}
            page={page}
            rowsPerPage={rowsPerPage}
            rowsPerPageOptions={[10, 20, 50]}
            onPageChange={(_, nextPage) => setPage(nextPage)}
            onRowsPerPageChange={(event) => {
              setRowsPerPage(Number(event.target.value));
              setPage(0);
            }}
          />
        </Stack>
      )}

      <GenerateQuestionsDialog
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        documents={readyDocuments}
        initialDocumentId={filters.documentId || readyDocuments[0]?.id}
        className={className}
        onImmediateResults={(returned, docId) => {
          setImmediateQuestions(returned);
          setHighlightedIds(returned.map((q) => q.id));
          setFilters((prev) => ({ ...prev, documentId: docId }));
          setPage(0);
          onDocumentStatsChanged?.(docId);
          reload();
        }}
        onJobStarted={(jobId, docId) => {
          setLocalJobId(jobId);
          setLocalJobDocId(docId);
          onJobStarted?.(jobId, docId);
        }}
      />

      <EditQuestionDialog
        questionId={editingQuestionId}
        open={Boolean(editingQuestionId)}
        onClose={() => setEditingQuestionId(null)}
        onSaved={handleEditSaved}
      />

      <Dialog
        open={Boolean(sourceViewer)}
        onClose={() => setSourceViewer(null)}
        fullWidth
        maxWidth="lg"
        aria-labelledby="ai-source-viewer-title"
      >
        <DialogTitle id="ai-source-viewer-title">{sourceViewer?.title}</DialogTitle>
        <DialogContent dividers sx={{ minHeight: 420 }}>
          {sourceViewer?.loading ? (
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 4 }}>
              <CircularProgress size={20} />
              <Typography variant="body2" color="text.secondary">
                Opening authorised document preview...
              </Typography>
            </Stack>
          ) : sourceViewer?.error ? (
            <Alert severity="error">{sourceViewer.error}</Alert>
          ) : sourceViewer?.url ? (
            <Box
              component="iframe"
              title={sourceViewer.title}
              src={sourceViewer.url}
              sx={{ width: "100%", height: "65dvh", border: 0, borderRadius: 1 }}
            />
          ) : null}
        </DialogContent>
        <DialogActions>
          {sourceViewer?.url && (
            <Button
              component="a"
              href={sourceViewer.url}
              target="_blank"
              rel="noopener noreferrer"
              startIcon={<OpenInNewOutlined />}
            >
              Open in new tab
            </Button>
          )}
          <Button onClick={() => setSourceViewer(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
