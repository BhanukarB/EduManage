"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from "react";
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
  LinearProgress,
  MenuItem,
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
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import UploadFile from "@mui/icons-material/UploadFile";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { uploadStudyMaterialToS3 } from "@/lib/s3-upload";
import { MaterialViewerDialog } from "@/components/materials/material-viewer-dialog";
import {
  AI_SUPPORTED_MIME_TYPES,
  getAiDocumentStatus,
  processStudyMaterialAi,
  type AiDocumentStatusResponse,
  type AiJobDto,
  type StudyMaterialAiDocumentMapping,
} from "@/lib/ai-api";
import { useAiContext, useAiJobPolling } from "@/lib/use-ai";
import { AiDocumentStatus, mapProcessingStatusCode } from "@/components/ai/ai-document-status";
import { GenerateQuestionsDialog } from "@/components/ai/generate-questions-dialog";
import { QuestionGenerationProgress } from "@/components/ai/question-generation-progress";
import { AiQuestionBank, type ScopedAiDocument } from "@/components/ai/ai-question-bank";

export type MaterialType = 1 | 2;
type MaterialVisibilityFilter = "my-active" | "my-inactive" | "others";

const VISIBILITY_OPTIONS: {
  value: MaterialVisibilityFilter;
  label: string;
  color: string;
}[] = [
  { value: "my-active", label: "My active uploads", color: "success.main" },
  { value: "my-inactive", label: "My inactive uploads", color: "text.secondary" },
  { value: "others", label: "Other teachers", color: "primary.main" },
];

interface StudyMaterialItem {
  id: string;
  orgId: string;
  branchId: string | null;
  classId: string;
  subjectId: string | null;
  detail: string | null;
  topic: string;
  teacherUserId: string;
  teacherName: string | null;
  isOwner: boolean;
  materialType: number;
  isActive: boolean;
  aiDocumentId?: string | null;
  aiUnsupported?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StudyMaterialPage {
  items: StudyMaterialItem[];
  total: number;
  page: number;
  pageSize: number;
}

interface MaterialFormState {
  subjectId: string;
  topic: string;
  detail: string;
  materialUrl: string;
  hasExistingFile: boolean;
  fileName: string;
}

const ACCEPTED_MATERIAL_EXTENSIONS =
  ".pdf,.jpg,.jpeg,.png,.webp,.txt,.doc,.docx,.ppt,.pptx,.xls,.xlsx";

export type QuestionMaterialSubtab = "uploaded" | "ai-bank";

export function TeacherMaterialsTab({
  branchId,
  classId,
  className,
  materialType,
  subjectId,
  subjects,
  onSubjectChange,
  questionSubtab = "uploaded",
  onQuestionSubtabChange,
  selectedAiDocumentId,
  onViewAiQuestions,
  activeAiJobId,
  activeAiJobDocumentId,
  onAiJobStarted,
  onAiJobCleared,
}: {
  branchId: string;
  classId: string;
  className?: string | null;
  materialType: MaterialType;
  subjectId: string | null;
  subjects?: { subjectId: string; subjectName: string }[];
  onSubjectChange?: (nextSubjectId: string) => void;
  questionSubtab?: QuestionMaterialSubtab;
  onQuestionSubtabChange?: (next: QuestionMaterialSubtab) => void;
  selectedAiDocumentId?: string | null;
  onViewAiQuestions?: (documentId: string) => void;
  activeAiJobId?: string | null;
  activeAiJobDocumentId?: string | null;
  onAiJobStarted?: (jobId: string, documentId: string) => void;
  onAiJobCleared?: () => void;
}): ReactElement {
  const isQuestionMaterial = materialType === 1;
  const labelSingular = isQuestionMaterial ? "question material" : "study material";
  const labelTitle = isQuestionMaterial ? "Question material" : "Study material";

  const aiContext = useAiContext();
  const [internalQuestionSubtab, setInternalQuestionSubtab] =
    useState<QuestionMaterialSubtab>(questionSubtab);
  const effectiveQuestionSubtab = onQuestionSubtabChange ? questionSubtab : internalQuestionSubtab;
  const setQuestionSubtab = (next: QuestionMaterialSubtab): void => {
    if (onQuestionSubtabChange) onQuestionSubtabChange(next);
    else setInternalQuestionSubtab(next);
  };

  const activeSubjectId = subjectId ?? subjects?.[0]?.subjectId ?? null;
  const [visibility, setVisibility] = useState<MaterialVisibilityFilter>("my-active");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StudyMaterialItem | null>(null);
  const [form, setForm] = useState<MaterialFormState>({
    subjectId: activeSubjectId ?? "",
    topic: "",
    detail: "",
    materialUrl: "",
    hasExistingFile: false,
    fileName: "",
  });
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [aiUploadWarning, setAiUploadWarning] = useState<string | null>(null);
  const [docStatusById, setDocStatusById] = useState<Record<string, AiDocumentStatusResponse>>({});
  const [generateDocId, setGenerateDocId] = useState<string | null>(null);
  const [processingMaterialId, setProcessingMaterialId] = useState<string | null>(null);
  const [fileMimeType, setFileMimeType] = useState<string>("");
  const [localJobId, setLocalJobId] = useState<string | null>(null);
  const [localJobDocId, setLocalJobDocId] = useState<string | null>(null);

  const effectiveJobId = activeAiJobId ?? localJobId;
  const effectiveJobDocId = activeAiJobDocumentId ?? localJobDocId;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const queryParams = new URLSearchParams({
    materialType: String(materialType),
    scope: visibility === "others" ? "others" : "mine",
    page: String(page),
    pageSize: String(pageSize),
  });
  if (visibility === "my-active") queryParams.set("isActive", "true");
  if (visibility === "my-inactive") queryParams.set("isActive", "false");
  if (activeSubjectId) queryParams.set("subjectId", activeSubjectId);
  if (debouncedSearch) queryParams.set("search", debouncedSearch);

  const listPath = `organisations/branches/${branchId}/classes/${classId}/study-materials?${queryParams}`;
  const {
    data: materialsPage,
    loading,
    error: loadError,
    reload,
  } = useApi<StudyMaterialPage>(
    isQuestionMaterial && effectiveQuestionSubtab === "ai-bank" ? null : listPath,
    {
      fallbackError: `Could not load ${labelSingular}.`,
    },
  );

  // When AI Question Bank sub-tab is active, fetch all accessible class/subject AI document mappings.
  const scopedAiDocsQuery = new URLSearchParams();
  if (activeSubjectId) scopedAiDocsQuery.set("subjectId", activeSubjectId);
  const scopedAiDocsQs = scopedAiDocsQuery.toString();
  const scopedAiDocsPath =
    isQuestionMaterial && effectiveQuestionSubtab === "ai-bank"
      ? `organisations/branches/${branchId}/classes/${classId}/study-materials/ai-documents${scopedAiDocsQs ? `?${scopedAiDocsQs}` : ""}`
      : null;
  const { data: scopedAiMappings } = useApi<StudyMaterialAiDocumentMapping[]>(scopedAiDocsPath, {
    fallbackError: "Could not load class study materials.",
  });

  const refreshDocStatus = useCallback(async (documentId: string): Promise<void> => {
    try {
      const status = await getAiDocumentStatus(documentId);
      setDocStatusById((prev) => ({ ...prev, [documentId]: status }));
    } catch {
      // Ignore individual status lookup errors; card/row handles missing state gracefully.
    }
  }, []);

  useEffect(() => {
    if (isQuestionMaterial || !aiContext.hasRead || !materialsPage?.items.length) return;
    const docIds = Array.from(
      new Set(
        materialsPage.items
          .map((item) => item.aiDocumentId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (docIds.length === 0) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fetchAll = async (): Promise<void> => {
      const results = await Promise.allSettled(
        docIds.map(async (id) => ({ id, status: await getAiDocumentStatus(id) })),
      );
      if (!active) return;

      let hasActiveProcessing = false;
      setDocStatusById((prev) => {
        const next = { ...prev };
        for (const res of results) {
          if (res.status === "fulfilled") {
            next[res.value.id] = res.value.status;
            if (res.value.status.processingStatus === 0 || res.value.status.processingStatus === 1) {
              hasActiveProcessing = true;
            }
          }
        }
        return next;
      });

      if (hasActiveProcessing && active) {
        timer = setTimeout(() => void fetchAll(), 4000);
      }
    };
    void fetchAll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [isQuestionMaterial, aiContext.hasRead, materialsPage]);

  const handleStudyMaterialJobCompleted = useCallback(
    (job: AiJobDto): void => {
      if (effectiveJobDocId) {
        void refreshDocStatus(effectiveJobDocId);
      }
      if (job.status === 2) {
        setNotice("AI question generation completed.");
      }
    },
    [effectiveJobDocId, refreshDocStatus],
  );

  const studyJobPolling = useAiJobPolling(
    !isQuestionMaterial ? effectiveJobId : null,
    handleStudyMaterialJobCompleted,
  );

  const scopedAiDocuments: ScopedAiDocument[] = useMemo(() => {
    const items = scopedAiMappings ?? [];
    return items.map((item) => ({
      id: item.aiDocumentId,
      label: item.topic,
      processingStatus: docStatusById[item.aiDocumentId]?.processingStatus,
    }));
  }, [scopedAiMappings, docStatusById]);

  const error = actionError ?? loadError;

  const openCreateDialog = (): void => {
    setEditingItem(null);
    setForm({
      subjectId: activeSubjectId ?? "",
      topic: "",
      detail: "",
      materialUrl: "",
      hasExistingFile: false,
      fileName: "",
    });
    setUploadProgress(0);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEditDialog = (item: StudyMaterialItem): void => {
    setEditingItem(item);
    setForm({
      subjectId: item.subjectId ?? activeSubjectId ?? "",
      topic: item.topic,
      detail: item.detail ?? "",
      materialUrl: "",
      hasExistingFile: true,
      fileName: "",
    });
    setUploadProgress(0);
    setFormError(null);
    setDialogOpen(true);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setUploadProgress(0);
    setFormError(null);
    setAiUploadWarning(null);
    try {
      const publicUrl = await uploadStudyMaterialToS3({
        file,
        entityId: classId,
        onProgress: setUploadProgress,
      });
      setFileMimeType(file.type || "application/pdf");
      setForm((current) => ({
        ...current,
        materialUrl: publicUrl,
        hasExistingFile: true,
        fileName: file.name,
      }));
    } catch (reason: unknown) {
      setFormError(extractErrorMessage(reason, `Could not upload ${labelSingular} file.`));
    } finally {
      setUploadingFile(false);
      event.target.value = "";
    }
  };

  const handleProcessForAi = async (item: StudyMaterialItem): Promise<void> => {
    setProcessingMaterialId(item.id);
    setActionError(null);
    setAiUploadWarning(null);
    setNotice(null);
    try {
      const result = await processStudyMaterialAi(branchId, classId, item.id);
      setNotice(
        result.processingStatus === 2
          ? `"${item.topic}" is ready for AI question generation.`
          : `"${item.topic}" queued for AI processing.`,
      );
      await refreshDocStatus(result.aiDocumentId);
      reload();
    } catch (reason: unknown) {
      setActionError(extractErrorMessage(reason, `Could not process "${item.topic}" for AI.`));
    } finally {
      setProcessingMaterialId(null);
    }
  };

  const handleSave = async (): Promise<void> => {
    const topic = form.topic.trim();
    if (!topic) {
      setFormError("Topic is required.");
      return;
    }
    if (!form.hasExistingFile) {
      setFormError("Please upload a file first.");
      return;
    }

    setSaving(true);
    setFormError(null);
    setActionError(null);
    setNotice(null);
    try {
      const basePath = `organisations/branches/${branchId}/classes/${classId}/study-materials`;
      let savedItem: StudyMaterialItem;
      const shouldProcessAi =
        !isQuestionMaterial &&
        aiContext.hasManage &&
        (!editingItem || Boolean(form.materialUrl.trim())) &&
        (!fileMimeType || AI_SUPPORTED_MIME_TYPES.has(fileMimeType));

      if (editingItem) {
        savedItem = await api<StudyMaterialItem>(`${basePath}/${editingItem.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ...(form.subjectId ? { subjectId: form.subjectId } : {}),
            topic,
            detail: form.detail.trim(),
            ...(form.materialUrl.trim() ? { materialUrl: form.materialUrl.trim() } : {}),
          }),
        });
        setNotice(`${labelTitle} updated.`);
      } else {
        savedItem = await api<StudyMaterialItem>(basePath, {
          method: "POST",
          body: JSON.stringify({
            ...(form.subjectId ? { subjectId: form.subjectId } : {}),
            topic,
            detail: form.detail.trim(),
            materialUrl: form.materialUrl.trim(),
            materialType,
            isActive: true,
          }),
        });
        setNotice(`${labelTitle} uploaded.`);
      }

      if (shouldProcessAi) {
        try {
          const aiResult = await processStudyMaterialAi(branchId, classId, savedItem.id);
          await refreshDocStatus(aiResult.aiDocumentId);
        } catch (aiReason: unknown) {
          setAiUploadWarning(
            extractErrorMessage(
              aiReason,
              "Study material was saved, but AI processing could not be started. You can retry from the table.",
            ),
          );
        }
      }

      setFileMimeType("");
      setDialogOpen(false);
      reload();
    } catch (reason: unknown) {
      setFormError(extractErrorMessage(reason, `Could not save ${labelSingular}.`));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: StudyMaterialItem): Promise<void> => {
    setBusyId(item.id);
    setActionError(null);
    setNotice(null);
    try {
      const nextActive = !item.isActive;
      await api<StudyMaterialItem>(
        `organisations/branches/${branchId}/classes/${classId}/study-materials/${item.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ isActive: nextActive }),
        },
      );
      setNotice(nextActive ? `${labelTitle} activated.` : `${labelTitle} deactivated.`);
      reload();
    } catch (reason: unknown) {
      setActionError(extractErrorMessage(reason, `Could not update ${labelSingular} status.`));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2}>
      {isQuestionMaterial && (
        <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
          <Button
            variant={effectiveQuestionSubtab === "uploaded" ? "contained" : "outlined"}
            startIcon={<DescriptionOutlined />}
            onClick={() => setQuestionSubtab("uploaded")}
          >
            Uploaded Question Material
          </Button>
          <Button
            variant={effectiveQuestionSubtab === "ai-bank" ? "contained" : "outlined"}
            startIcon={<AutoAwesomeOutlined />}
            onClick={() => setQuestionSubtab("ai-bank")}
          >
            AI Question Bank
          </Button>
        </Stack>
      )}

      {isQuestionMaterial && effectiveQuestionSubtab === "ai-bank" ? (
        <AiQuestionBank
          scopedDocuments={scopedAiDocuments}
          initialDocumentId={selectedAiDocumentId}
          className={className}
          activeJobId={effectiveJobId}
          activeJobDocumentId={effectiveJobDocId}
          onJobStarted={(jobId, docId) => {
            setLocalJobId(jobId);
            setLocalJobDocId(docId);
            onAiJobStarted?.(jobId, docId);
          }}
          onJobCleared={() => {
            setLocalJobId(null);
            setLocalJobDocId(null);
            onAiJobCleared?.();
          }}
          onDocumentStatsChanged={(docId) => void refreshDocStatus(docId)}
        />
      ) : (
        <>
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        alignItems={{ md: "center" }}
        justifyContent="space-between"
      >
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} flexWrap="wrap">
          {subjects && subjects.length > 0 && activeSubjectId && (
            <TextField
              select
              label="Subject"
              size="small"
              value={activeSubjectId}
              onChange={(event) => {
                setPage(1);
                onSubjectChange?.(event.target.value);
              }}
              sx={{ minWidth: 200 }}
            >
              {subjects.map((subject) => (
                <MenuItem key={subject.subjectId} value={subject.subjectId}>
                  {subject.subjectName}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            select
            label="Visibility"
            size="small"
            value={visibility}
            onChange={(event) => {
              setVisibility(event.target.value as MaterialVisibilityFilter);
              setPage(1);
            }}
            slotProps={{
              select: {
                renderValue: (selected) => {
                  const option = VISIBILITY_OPTIONS.find((item) => item.value === selected);
                  return (
                    <Box component="span" sx={{ color: option?.color ?? "text.primary", fontWeight: 600 }}>
                      {option?.label ?? String(selected)}
                    </Box>
                  );
                },
              },
            }}
            sx={{ minWidth: 220 }}
          >
            {VISIBILITY_OPTIONS.map((option) => (
              <MenuItem
                key={option.value}
                value={option.value}
                sx={{ color: option.color, fontWeight: 600 }}
              >
                {option.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            label="Search topic"
            placeholder="Search by topic..."
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            sx={{ minWidth: { xs: "100%", sm: 240 } }}
          />
        </Stack>
        <Button
          variant="contained"
          startIcon={<UploadFile />}
          onClick={openCreateDialog}
        >
          Upload {labelSingular}
        </Button>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      {aiUploadWarning && (
        <Alert severity="info" onClose={() => setAiUploadWarning(null)}>
          {aiUploadWarning}
        </Alert>
      )}

      {!isQuestionMaterial && (
        <QuestionGenerationProgress
          job={studyJobPolling.job}
          polling={studyJobPolling.polling}
          retrying={studyJobPolling.retrying}
          error={studyJobPolling.error}
          onRetry={() => void studyJobPolling.retry()}
          onDismiss={() => {
            setLocalJobId(null);
            setLocalJobDocId(null);
            onAiJobCleared?.();
          }}
          onViewResults={() => {
            if (effectiveJobDocId) {
              onViewAiQuestions?.(effectiveJobDocId);
            }
          }}
        />
      )}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} aria-label={`Loading ${labelSingular}`} />
        </Box>
      ) : (
        <Box>
          <TableContainer>
            <Table className="mobile-records tile-records" aria-label={labelTitle} sx={{ minWidth: 680 }}>
              <TableHead sx={{ "& th": { fontWeight: 700, bgcolor: "transparent" } }}>
                <TableRow>
                  <TableCell align="center">Topic</TableCell>
                  <TableCell align="center">Details</TableCell>
                  <TableCell align="center">Uploaded by</TableCell>
                  <TableCell align="center">Status</TableCell>
                  {!isQuestionMaterial && <TableCell align="center">AI Questions</TableCell>}
                  <TableCell align="center">File</TableCell>
                  <TableCell align="center">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {materialsPage?.items.map((item) => {
                  const isBusy = busyId === item.id;
                  const topicTags = item.topic
                    .split(",")
                    .map((part) => part.trim())
                    .filter(Boolean);

                  return (
                    <TableRow key={item.id} hover>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>
                        <Stack
                          direction="row"
                          spacing={0.5}
                          flexWrap="wrap"
                          useFlexGap
                          justifyContent={{ xs: "flex-start", sm: "center" }}
                        >
                          {topicTags.length > 0 ? (
                            topicTags.map((tag, index) => (
                              <Chip key={`${item.id}-topic-${index}`} label={tag} size="small" variant="outlined" />
                            ))
                          ) : (
                            item.topic
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell data-label="Details" align="center">{item.detail || "—"}</TableCell>
                      <TableCell data-label="Uploaded by" align="center">
                        {item.isOwner ? (
                          <Chip
                            label="You"
                            size="small"
                            color="primary"
                            variant="outlined"
                            sx={{ justifySelf: { xs: "end", sm: "center" } }}
                          />
                        ) : (
                          item.teacherName || "Teacher"
                        )}
                      </TableCell>
                      <TableCell data-label="Status" align="center">
                        <Chip
                          label={item.isActive ? "Active" : "Inactive"}
                          color={item.isActive ? "success" : "default"}
                          size="small"
                          sx={{ justifySelf: { xs: "end", sm: "center" } }}
                        />
                      </TableCell>
                      {!isQuestionMaterial && (
                        <TableCell data-label="AI Questions" align="center">
                          {(() => {
                            const docStatus = item.aiDocumentId
                              ? docStatusById[item.aiDocumentId]
                              : undefined;
                            const uiState = item.aiUnsupported
                              ? "unsupported"
                              : mapProcessingStatusCode(docStatus?.processingStatus);
                            const count = docStatus?.totalQuestions ?? 0;

                            return (
                              <Stack
                                spacing={0.75}
                                alignItems={{ xs: "flex-end", sm: "center" }}
                              >
                                <AiDocumentStatus state={uiState} progress={docStatus?.progress} />
                                {uiState === "ready" && (
                                  <Typography variant="caption" color="text.secondary">
                                    {count} {count === 1 ? "question" : "questions"}
                                  </Typography>
                                )}
                                {item.aiDocumentId && uiState === "ready" ? (
                                  <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                                    {count > 0 && onViewAiQuestions && (
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<AutoAwesomeOutlined fontSize="small" />}
                                        onClick={() => onViewAiQuestions(item.aiDocumentId!)}
                                      >
                                        View questions
                                      </Button>
                                    )}
                                    {aiContext.hasManage && (
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<AutoAwesomeOutlined fontSize="small" />}
                                        onClick={() => setGenerateDocId(item.aiDocumentId!)}
                                      >
                                        {count > 0 ? "Generate more" : "Generate questions"}
                                      </Button>
                                    )}
                                  </Stack>
                                ) : (
                                  !item.aiUnsupported &&
                                  aiContext.hasManage &&
                                  (!item.aiDocumentId || uiState === "failed") && (
                                    <Button
                                      size="small"
                                      variant="text"
                                      startIcon={
                                        processingMaterialId === item.id ? (
                                          <CircularProgress size={14} color="inherit" />
                                        ) : (
                                          <AutoAwesomeOutlined fontSize="small" />
                                        )
                                      }
                                      disabled={processingMaterialId === item.id}
                                      onClick={() => void handleProcessForAi(item)}
                                    >
                                      {processingMaterialId === item.id
                                        ? "Processing..."
                                        : uiState === "failed"
                                          ? "Retry AI"
                                          : "Process for AI"}
                                    </Button>
                                  )
                                )}
                              </Stack>
                            );
                          })()}
                        </TableCell>
                      )}
                      <TableCell data-label="File" align="center">
                        <Box sx={{ display: "flex", justifyContent: { xs: "flex-end", sm: "center" }, justifySelf: { xs: "end", sm: "center" } }}>
                          <MaterialViewerDialog
                            title={item.topic}
                            contentPath={`organisations/branches/${branchId}/classes/${classId}/study-materials/${item.id}/content`}
                          />
                        </Box>
                      </TableCell>
                      <TableCell data-label="Actions" align="center">
                        {item.isOwner ? (
                          <Stack
                            direction="row"
                            spacing={1}
                            flexWrap="wrap"
                            useFlexGap
                            justifyContent={{ xs: "flex-end", sm: "center" }}
                          >
                            <Button
                              size="small"
                              variant="outlined"
                              disabled={isBusy}
                              onClick={() => openEditDialog(item)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color={item.isActive ? "warning" : "success"}
                              disabled={isBusy}
                              onClick={() => void handleToggleActive(item)}
                            >
                              {item.isActive ? "Deactivate" : "Activate"}
                            </Button>
                          </Stack>
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            —
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!materialsPage?.items.length && (
                  <TableRow>
                    <TableCell colSpan={isQuestionMaterial ? 6 : 7} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        No {labelSingular} found matching your filters.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          {materialsPage && (
            <TablePagination
              component="div"
              count={materialsPage.total}
              page={materialsPage.page - 1}
              rowsPerPage={materialsPage.pageSize}
              rowsPerPageOptions={Array.from(new Set([5, 10, 25, 50, materialsPage.pageSize])).sort((a, b) => a - b)}
              onPageChange={(_, index) => setPage(index + 1)}
              onRowsPerPageChange={(event) => {
                setPage(1);
                setPageSize(Number(event.target.value));
              }}
            />
          )}
        </Box>
      )}

      <Dialog
        open={dialogOpen}
        onClose={() => !saving && !uploadingFile && setDialogOpen(false)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="material-dialog-title"
      >
        <DialogTitle id="material-dialog-title">
          {editingItem ? `Update ${labelSingular}` : `Upload ${labelSingular}`}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {formError && <Alert severity="error">{formError}</Alert>}
            {subjects && subjects.length > 0 && (
              <TextField
                select
                label="Subject"
                value={form.subjectId}
                onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
              >
                {subjects.map((subject) => (
                  <MenuItem key={subject.subjectId} value={subject.subjectId}>
                    {subject.subjectName}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              required
              label="Topics"
              placeholder="e.g. Arrays, Stacks, Queues"
              helperText="Enter one or more comma-separated topics for search."
              value={form.topic}
              onChange={(event) => setForm({ ...form, topic: event.target.value })}
            />
            <TextField
              label="Details"
              multiline
              minRows={2}
              placeholder={`Brief description of this ${labelSingular}`}
              value={form.detail}
              onChange={(event) => setForm({ ...form, detail: event.target.value })}
            />
            <Box>
              <input
                ref={fileInputRef}
                type="file"
                hidden
                accept={ACCEPTED_MATERIAL_EXTENSIONS}
                onChange={(event) => void handleFileChange(event)}
              />
              <Button
                type="button"
                variant="outlined"
                startIcon={<UploadFile />}
                disabled={uploadingFile || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                {form.hasExistingFile ? "Replace file" : "Choose file to upload"}
              </Button>
              <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 0.75 }}>
                Supported: PDF, JPEG, PNG, WebP, TXT, DOC/DOCX, PPT/PPTX, XLS/XLSX (max 5 MB).
              </Typography>
              {uploadingFile && (
                <Box sx={{ mt: 1 }}>
                  <LinearProgress variant="determinate" value={uploadProgress} />
                  <Typography variant="caption" color="text.secondary">
                    Uploading securely... {uploadProgress}%
                  </Typography>
                </Box>
              )}
              {form.hasExistingFile && !uploadingFile && (
                <Typography variant="body2" color="success.main" sx={{ mt: 1 }}>
                  {form.fileName ? `Uploaded: ${form.fileName}` : "File attached and ready."}
                </Typography>
              )}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={saving || uploadingFile}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleSave()}
            disabled={saving || uploadingFile || !form.topic.trim() || !form.hasExistingFile}
          >
            {editingItem ? "Save changes" : `Upload ${labelSingular}`}
          </Button>
        </DialogActions>
      </Dialog>

      <GenerateQuestionsDialog
        open={Boolean(generateDocId)}
        onClose={() => setGenerateDocId(null)}
        documents={
          materialsPage?.items
            .filter((item): item is StudyMaterialItem & { aiDocumentId: string } =>
              Boolean(item.aiDocumentId),
            )
            .map((item) => ({ id: item.aiDocumentId, label: item.topic })) ?? []
        }
        initialDocumentId={generateDocId}
        className={className}
        onImmediateResults={(returned, docId) => {
          void refreshDocStatus(docId);
          setNotice(
            `Found ${returned.length} matching ${returned.length === 1 ? "question" : "questions"} in the AI bank.`,
          );
        }}
        onJobStarted={(jobId, docId) => {
          setLocalJobId(jobId);
          setLocalJobDocId(docId);
          onAiJobStarted?.(jobId, docId);
        }}
      />
        </>
      )}
    </Stack>
  );
}
