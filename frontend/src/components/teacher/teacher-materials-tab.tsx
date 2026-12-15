"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  LinearProgress,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import MoreVert from "@mui/icons-material/MoreVert";
import ToggleOffOutlined from "@mui/icons-material/ToggleOffOutlined";
import ToggleOnOutlined from "@mui/icons-material/ToggleOnOutlined";
import UploadFile from "@mui/icons-material/UploadFile";
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined";
import { api, captureActiveApiContext, extractErrorMessage, type ApiContextHeaders } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { uploadStudyMaterialToS3 } from "@/lib/s3-upload";
import { MaterialViewerDialog } from "@/components/materials/material-viewer-dialog";
import {
  AI_SUPPORTED_MIME_TYPES,
  getAiDocumentStatus,
  getAiDocumentStatuses,
  processStudyMaterialAi,
  type AiDocumentStatusResponse,
  type AiJobDto,
  type QuestionDto,
  type StudyMaterialAiDocumentMapping,
} from "@/lib/ai-api";
import { useAiContext } from "@/lib/use-ai";
import { AiDocumentStatus, mapProcessingStatusCode } from "@/components/ai/ai-document-status";
import { GenerateQuestionsDialog } from "@/components/ai/generate-questions-dialog";
import { RowQuestionGenerationProgress } from "@/components/ai/question-generation-progress";
import { AiQuestionBank, type ScopedAiDocument } from "@/components/ai/ai-question-bank";
import { ShareQuestionsDialog, type BuilderQuestionItem } from "@/components/teacher/share-questions-dialog";
import { SharedPracticeSetsPanel } from "@/components/teacher/shared-practice-sets-panel";
import { TeacherQuestionBankPanel } from "@/components/teacher/teacher-question-bank-panel";
import type { BankQuestion } from "@/lib/assessment-api";

export type MaterialType = 1 | 2;
type MaterialVisibilityFilter = "my-active" | "my-inactive" | "others";

const VISIBILITY_OPTIONS: {
  value: MaterialVisibilityFilter;
  label: string;
  color: string;
}[] = [
  { value: "my-active", label: "Visible to students", color: "success.main" },
  { value: "my-inactive", label: "Hidden from students", color: "text.secondary" },
  { value: "others", label: "From other teachers", color: "primary.main" },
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

export type QuestionMaterialSubtab = "uploaded" | "ai-bank" | "custom-bank" | "shared";

const AI_DOC_JOBS_STORAGE_KEY = "cm_ai_doc_jobs";
const EMPTY_DOC_JOBS_RAW = "{}";

function subscribeAiDocJobs(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: StorageEvent): void => {
    if (event.key === AI_DOC_JOBS_STORAGE_KEY) callback();
  };
  window.addEventListener("storage", handler);
  window.addEventListener("cm-ai-doc-jobs-changed", callback);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener("cm-ai-doc-jobs-changed", callback);
  };
}

function getAiDocJobsSnapshot(): string {
  if (typeof window === "undefined") return EMPTY_DOC_JOBS_RAW;
  try {
    return window.localStorage.getItem(AI_DOC_JOBS_STORAGE_KEY) ?? EMPTY_DOC_JOBS_RAW;
  } catch {
    return EMPTY_DOC_JOBS_RAW;
  }
}

function getAiDocJobsServerSnapshot(): string {
  return EMPTY_DOC_JOBS_RAW;
}

function parseStoredDocJobs(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function TeacherMaterialsTab({
  branchId,
  classId,
  className,
  groupType,
  groupId,
  academicSessionId,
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
  initialAction,
}: {
  branchId: string;
  classId: string;
  className?: string | null;
  groupType?: "sections" | "batches";
  groupId?: string;
  academicSessionId?: string;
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
  initialAction?: "upload" | "generate" | null;
}): ReactElement {
  const isQuestionMaterial = materialType === 1;
  const labelSingular = isQuestionMaterial ? "question paper" : "study notes";
  const labelTitle = isQuestionMaterial ? "Question Papers" : "Study Notes";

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
  const [dialogOpen, setDialogOpen] = useState(initialAction === "upload" && !isQuestionMaterial);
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
  const [sessionDocJobs, setSessionDocJobs] = useState<Record<string, string>>({});
  const [actionMenu, setActionMenu] = useState<{
    anchorEl: HTMLElement;
    item: StudyMaterialItem;
  } | null>(null);
  const [aiMenu, setAiMenu] = useState<{
    anchorEl: HTMLElement;
    documentId: string;
    count: number;
  } | null>(null);
  const selectionContextKey = `${branchId}:${classId}:${groupType ?? ""}:${groupId ?? ""}:${activeSubjectId ?? ""}`;
  const [selectedAiState, setSelectedAiState] = useState<{
    key: string;
    questions: QuestionDto[];
    bankQuestions: BankQuestion[];
  }>({ key: selectionContextKey, questions: [], bankQuestions: [] });
  const selectedAiQuestions =
    selectedAiState.key === selectionContextKey ? selectedAiState.questions : [];
  const selectedBankQuestions =
    selectedAiState.key === selectionContextKey ? selectedAiState.bankQuestions : [];
  const setSelectedAiQuestions = useCallback(
    (questions: QuestionDto[]) => {
      setSelectedAiState((prev) => ({
        key: selectionContextKey,
        questions,
        bankQuestions: prev.key === selectionContextKey ? prev.bankQuestions : [],
      }));
    },
    [selectionContextKey],
  );
  const setSelectedBankQuestions = useCallback(
    (bankQuestions: BankQuestion[]) => {
      setSelectedAiState((prev) => ({
        key: selectionContextKey,
        questions: prev.key === selectionContextKey ? prev.questions : [],
        bankQuestions,
      }));
    },
    [selectionContextKey],
  );
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareInitialMode, setShareInitialMode] = useState<"practice" | "test">("practice");
  const [sharedRefreshKey, setSharedRefreshKey] = useState(0);

  const effectiveJobId = activeAiJobId ?? localJobId;
  const effectiveJobDocId = activeAiJobDocumentId ?? localJobDocId;

  const storedDocJobsRaw = useSyncExternalStore(
    subscribeAiDocJobs,
    getAiDocJobsSnapshot,
    getAiDocJobsServerSnapshot,
  );

  const persistDocJobsToStorage = useCallback((nextMap: Record<string, string>): void => {
    if (typeof window === "undefined") return;
    try {
      if (Object.keys(nextMap).length === 0) {
        window.localStorage.removeItem(AI_DOC_JOBS_STORAGE_KEY);
      } else {
        window.localStorage.setItem(AI_DOC_JOBS_STORAGE_KEY, JSON.stringify(nextMap));
      }
      window.dispatchEvent(new Event("cm-ai-doc-jobs-changed"));
    } catch {
      // Ignore storage quota errors.
    }
  }, []);

  const readStoredDocJobs = useCallback((): Record<string, string> => {
    return parseStoredDocJobs(getAiDocJobsSnapshot());
  }, []);

  const docJobs = useMemo(() => {
    const combined: Record<string, { jobId: string; startedInSession: boolean }> = {};
    for (const [docId, jobId] of Object.entries(parseStoredDocJobs(storedDocJobsRaw))) {
      combined[docId] = { jobId, startedInSession: false };
    }
    for (const [docId, jobId] of Object.entries(sessionDocJobs)) {
      combined[docId] = { jobId, startedInSession: true };
    }
    if (!isQuestionMaterial && activeAiJobId && activeAiJobDocumentId) {
      combined[activeAiJobDocumentId] = { jobId: activeAiJobId, startedInSession: true };
    }
    return combined;
  }, [storedDocJobsRaw, sessionDocJobs, isQuestionMaterial, activeAiJobId, activeAiJobDocumentId]);

  const registerDocJob = useCallback(
    (jobId: string, docId: string): void => {
      setSessionDocJobs((prev) => ({ ...prev, [docId]: jobId }));
      const stored = readStoredDocJobs();
      stored[docId] = jobId;
      persistDocJobsToStorage(stored);
    },
    [persistDocJobsToStorage, readStoredDocJobs],
  );

  const removeStoredDocJob = useCallback(
    (docId: string): void => {
      const stored = readStoredDocJobs();
      if (docId in stored) {
        delete stored[docId];
        persistDocJobsToStorage(stored);
      }
    },
    [persistDocJobsToStorage, readStoredDocJobs],
  );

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
    isQuestionMaterial && effectiveQuestionSubtab !== "uploaded" ? null : listPath,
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

  const refreshDocStatus = useCallback(async (documentId: string, context?: ApiContextHeaders): Promise<void> => {
    try {
      const status = await getAiDocumentStatus(documentId, context);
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
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fetchPending = async (targetIds: string[], retriesLeft = 2): Promise<void> => {
      if (!active || inFlight || targetIds.length === 0) return;
      inFlight = true;
      try {
        const statuses = await getAiDocumentStatuses(targetIds);
        if (!active) return;

        const nextPendingIds = targetIds.filter((id) => {
          const status = statuses[id];
          return status ? status.processingStatus === 0 || status.processingStatus === 1 : false;
        });

        setDocStatusById((prev) => {
          const next = { ...prev };
          for (const id of targetIds) {
            const status = statuses[id];
            if (status) next[id] = status;
          }
          return next;
        });

        if (nextPendingIds.length > 0 && active) {
          timer = setTimeout(() => void fetchPending(nextPendingIds), 4000);
        }
      } catch {
        if (active && retriesLeft > 0) {
          timer = setTimeout(() => void fetchPending(targetIds, retriesLeft - 1), 4000);
        }
      } finally {
        inFlight = false;
      }
    };
    void fetchPending(docIds);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [isQuestionMaterial, aiContext.hasRead, materialsPage]);

  const handleDocJobCompleted = useCallback(
    (docId: string, job: AiJobDto): void => {
      void refreshDocStatus(docId);
      if (job.status === 2) {
        removeStoredDocJob(docId);
      }
    },
    [refreshDocStatus, removeStoredDocJob],
  );

  const handleDocJobDismissed = useCallback(
    (docId: string): void => {
      removeStoredDocJob(docId);
      setSessionDocJobs((prev) => {
        if (!(docId in prev)) return prev;
        const next = { ...prev };
        delete next[docId];
        return next;
      });
      if (effectiveJobDocId === docId) {
        setLocalJobId(null);
        setLocalJobDocId(null);
        onAiJobCleared?.();
      }
    },
    [effectiveJobDocId, onAiJobCleared, removeStoredDocJob],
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

    const requestContext = captureActiveApiContext();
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
        }, undefined, requestContext);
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
        }, undefined, requestContext);
        setNotice(`${labelTitle} uploaded.`);
      }

      if (shouldProcessAi) {
        try {
          const aiResult = await processStudyMaterialAi(branchId, classId, savedItem.id, requestContext);
          await refreshDocStatus(aiResult.aiDocumentId, requestContext);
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
            Uploaded Papers
          </Button>
          <Button
            variant={effectiveQuestionSubtab === "ai-bank" ? "contained" : "outlined"}
            startIcon={<AutoAwesomeOutlined />}
            onClick={() => setQuestionSubtab("ai-bank")}
          >
            AI Questions
          </Button>
          <Button
            variant={effectiveQuestionSubtab === "custom-bank" ? "contained" : "outlined"}
            startIcon={<EditOutlined />}
            onClick={() => setQuestionSubtab("custom-bank")}
          >
            My Questions
          </Button>
          <Button
            variant={effectiveQuestionSubtab === "shared" ? "contained" : "outlined"}
            startIcon={<AssignmentTurnedInOutlined />}
            onClick={() => setQuestionSubtab("shared")}
          >
            Shared with Students
          </Button>
        </Stack>
      )}

      {isQuestionMaterial && effectiveQuestionSubtab === "custom-bank" ? (
        <TeacherQuestionBankPanel
          branchId={branchId}
          classId={classId}
          subjectId={activeSubjectId}
          selectedBankQuestions={selectedBankQuestions}
          onSelectionChange={setSelectedBankQuestions}
          onOpenBuilder={() => setShareDialogOpen(true)}
        />
      ) : isQuestionMaterial && effectiveQuestionSubtab === "shared" ? (
        <>
          {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
          <SharedPracticeSetsPanel
            branchId={branchId}
            classId={classId}
            subjectId={activeSubjectId ?? undefined}
            academicSessionId={academicSessionId}
            groupType={groupType}
            groupId={groupId}
            refreshKey={sharedRefreshKey}
          />
        </>
      ) : isQuestionMaterial && effectiveQuestionSubtab === "ai-bank" ? (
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
          selectionEnabled={Boolean(activeSubjectId)}
          selectedQuestions={selectedAiQuestions}
          onSelectionChange={setSelectedAiQuestions}
          onShareSelected={() => {
            setShareInitialMode("practice");
            setShareDialogOpen(true);
          }}
          onCreateTestSelected={() => {
            setShareInitialMode("test");
            setShareDialogOpen(true);
          }}
        />
      ) : (
        <>
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={1.5}
        alignItems={{ xs: "stretch", md: "center" }}
        justifyContent="space-between"
      >
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} flexWrap="wrap" useFlexGap>
          {subjects && subjects.length > 1 && activeSubjectId && (
            <TextField
              select
              label="Subject"
              size="small"
              value={activeSubjectId}
              onChange={(event) => {
                setPage(1);
                onSubjectChange?.(event.target.value);
              }}
              sx={{ minWidth: { xs: "100%", sm: 180 } }}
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
            sx={{ minWidth: { xs: "100%", sm: 200 } }}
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
            sx={{ minWidth: { xs: "100%", sm: 220 } }}
          />
        </Stack>
        <Button
          variant="contained"
          startIcon={<UploadFile />}
          onClick={openCreateDialog}
          sx={{ alignSelf: { xs: "stretch", md: "auto" }, whiteSpace: "nowrap" }}
        >
          Upload {labelTitle}
        </Button>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      {aiUploadWarning && (
        <Alert severity="info" onClose={() => setAiUploadWarning(null)}>
          {aiUploadWarning}
        </Alert>
      )}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} aria-label={`Loading ${labelSingular}`} />
        </Box>
      ) : (
        <Box>
          {/* Desktop table */}
          <TableContainer
            sx={{
              display: { xs: "none", md: "block" },
              overflowX: "auto",
            }}
          >
            <Table
              aria-label={labelTitle}
              sx={{
                minWidth: 620,
                tableLayout: "fixed",
                borderCollapse: "separate",
                borderSpacing: "0 8px",
              }}
            >
              <TableHead
                sx={{
                  "& th": {
                    fontWeight: 600,
                    fontSize: "0.8125rem",
                    color: "text.secondary",
                    bgcolor: "transparent",
                    borderBottom: 0,
                    py: 1,
                    whiteSpace: "nowrap",
                    width: isQuestionMaterial ? "33.33%" : "25%",
                  },
                }}
              >
                <TableRow>
                  <TableCell align="center">Topic</TableCell>
                  <TableCell align="center">File</TableCell>
                  {!isQuestionMaterial && <TableCell align="center">AI Actions</TableCell>}
                  <TableCell align="center">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {materialsPage?.items.map((item) => {
                  const isBusy = busyId === item.id;
                  const topicLabel =
                    item.topic
                      .split(",")
                      .map((part) => part.trim())
                      .filter(Boolean)
                      .join(", ") || item.topic;
                  const uploadedByLabel = item.isOwner ? "You" : item.teacherName || "Teacher";
                  const docStatus = item.aiDocumentId
                    ? docStatusById[item.aiDocumentId]
                    : undefined;
                  const uiState = item.aiUnsupported
                    ? "unsupported"
                    : mapProcessingStatusCode(docStatus?.processingStatus);
                  const count = docStatus?.totalQuestions ?? 0;
                  const rowJob = item.aiDocumentId ? docJobs[item.aiDocumentId] : undefined;
                  const isMenuOpen = actionMenu?.item.id === item.id;

                  return (
                    <TableRow
                      key={item.id}
                      sx={{
                        bgcolor: "secondary.main",
                        color: "common.white",
                        transition: "background-color 150ms ease",
                        "&:hover": {
                          bgcolor: "primary.main",
                        },
                        "& td": {
                          verticalAlign: "middle",
                          py: 1.5,
                          color: "common.white",
                          borderBottom: 0,
                        },
                        "& td:first-of-type": {
                          borderTopLeftRadius: 12,
                          borderBottomLeftRadius: 12,
                        },
                        "& td:last-of-type": {
                          borderTopRightRadius: 12,
                          borderBottomRightRadius: 12,
                        },
                        "& .MuiIconButton-root": { color: "common.white" },
                        "& .MuiButton-outlined": {
                          color: "common.white",
                          borderColor: "rgba(255, 255, 255, 0.6)",
                          "&:hover": {
                            borderColor: "common.white",
                            bgcolor: "rgba(255, 255, 255, 0.1)",
                          },
                        },
                      }}
                    >
                      <TableCell align="center">
                        <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="center">
                          <Typography variant="body2" fontWeight={600} color="inherit">
                            {topicLabel}
                          </Typography>
                          <Tooltip
                            title={
                              <Stack spacing={0.25} sx={{ py: 0.25 }}>
                                {item.detail && (
                                  <Typography variant="caption" color="inherit">
                                    Details: {item.detail}
                                  </Typography>
                                )}
                                <Typography variant="caption" color="inherit">
                                  Uploaded by: {uploadedByLabel}
                                </Typography>
                              </Stack>
                            }
                            arrow
                            enterTouchDelay={0}
                          >
                            <IconButton
                              size="small"
                              aria-label={`Details for ${item.topic}`}
                              sx={{ color: "text.secondary", p: 0.25, flexShrink: 0 }}
                            >
                              <InfoOutlined sx={{ fontSize: 17 }} />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                      <TableCell align="center">
                        <Box sx={{ display: "inline-flex", justifyContent: "center" }}>
                          <MaterialViewerDialog
                            title={item.topic}
                            contentPath={`organisations/branches/${branchId}/classes/${classId}/study-materials/${item.id}/content`}
                          />
                        </Box>
                      </TableCell>
                      {!isQuestionMaterial && (
                        <TableCell align="center">
                          <Stack spacing={1} alignItems="center">
                            <Stack
                              direction="row"
                              spacing={1}
                              alignItems="center"
                              justifyContent="center"
                              flexWrap="wrap"
                              useFlexGap
                            >
                              {uiState !== "not-processed" && uiState !== "ready" && (
                                <AiDocumentStatus state={uiState} progress={docStatus?.progress} />
                              )}
                              {item.aiDocumentId && uiState === "ready" ? (
                                (count > 0 && onViewAiQuestions) || aiContext.hasManage ? (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<AutoAwesomeOutlined fontSize="small" />}
                                    aria-haspopup="menu"
                                    aria-expanded={aiMenu?.documentId === item.aiDocumentId}
                                    onClick={(event) =>
                                      setAiMenu({
                                        anchorEl: event.currentTarget,
                                        documentId: item.aiDocumentId!,
                                        count,
                                      })
                                    }
                                    sx={{ whiteSpace: "nowrap" }}
                                  >
                                    AI actions
                                  </Button>
                                ) : (
                                  <Typography variant="caption" color="text.secondary" noWrap>
                                    {count} {count === 1 ? "question" : "questions"}
                                  </Typography>
                                )
                              ) : (
                                !item.aiUnsupported &&
                                aiContext.hasManage &&
                                (!item.aiDocumentId || uiState === "failed") && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={
                                      processingMaterialId === item.id ? (
                                        <CircularProgress size={14} color="inherit" />
                                      ) : (
                                        <AutoAwesomeOutlined fontSize="small" />
                                      )
                                    }
                                    disabled={processingMaterialId === item.id}
                                    onClick={() => void handleProcessForAi(item)}
                                    sx={{ whiteSpace: "nowrap" }}
                                  >
                                    {processingMaterialId === item.id
                                      ? "Processing..."
                                      : uiState === "failed"
                                        ? "Retry AI"
                                        : "Process with AI"}
                                  </Button>
                                )
                              )}
                            </Stack>
                            {item.aiDocumentId && rowJob && (
                              <RowQuestionGenerationProgress
                                jobId={rowJob.jobId}
                                documentId={item.aiDocumentId}
                                startedInSession={rowJob.startedInSession}
                                onCompleted={handleDocJobCompleted}
                                onDismiss={handleDocJobDismissed}
                                onViewResults={onViewAiQuestions}
                              />
                            )}
                          </Stack>
                        </TableCell>
                      )}
                      <TableCell align="center">
                        {item.isOwner ? (
                          <IconButton
                            size="small"
                            disabled={isBusy}
                            aria-label={`Actions for ${item.topic}`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            onClick={(event) =>
                              setActionMenu({ anchorEl: event.currentTarget, item })
                            }
                          >
                            <MoreVert fontSize="small" />
                          </IconButton>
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
                    <TableCell colSpan={isQuestionMaterial ? 3 : 4} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        No {labelSingular} found matching your filters.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Mobile cards */}
          <Stack spacing={1.5} sx={{ display: { xs: "flex", md: "none" } }}>
            {materialsPage?.items.map((item) => {
              const isBusy = busyId === item.id;
              const topicTags = item.topic
                .split(",")
                .map((part) => part.trim())
                .filter(Boolean);
              const uploadedByLabel = item.isOwner ? "You" : item.teacherName || "Teacher";
              const docStatus = item.aiDocumentId
                ? docStatusById[item.aiDocumentId]
                : undefined;
              const uiState = item.aiUnsupported
                ? "unsupported"
                : mapProcessingStatusCode(docStatus?.processingStatus);
              const count = docStatus?.totalQuestions ?? 0;
              const rowJob = item.aiDocumentId ? docJobs[item.aiDocumentId] : undefined;
              const isMenuOpen = actionMenu?.item.id === item.id;

              return (
                <Paper
                  key={item.id}
                  variant="outlined"
                  sx={{
                    p: 1.75,
                    borderRadius: 3,
                    position: "relative",
                    bgcolor: "secondary.main",
                    borderColor: "transparent",
                    color: "common.white",
                    transition: "background-color 150ms ease",
                    "&:hover": {
                      bgcolor: "primary.main",
                    },
                    "& .MuiIconButton-root": { color: "common.white" },
                    "& .MuiButton-outlined": {
                      color: "common.white",
                      borderColor: "rgba(255, 255, 255, 0.6)",
                      "&:hover": {
                        borderColor: "common.white",
                        bgcolor: "rgba(255, 255, 255, 0.1)",
                      },
                    },
                  }}
                >
                  {item.isOwner && (
                    <IconButton
                      size="small"
                      disabled={isBusy}
                      aria-label={`Actions for ${item.topic}`}
                      aria-haspopup="menu"
                      aria-expanded={isMenuOpen}
                      onClick={(event) =>
                        setActionMenu({ anchorEl: event.currentTarget, item })
                      }
                      sx={{ position: "absolute", top: 8, right: 8 }}
                    >
                      <MoreVert fontSize="small" />
                    </IconButton>
                  )}

                  <Stack spacing={1.5}>
                    {/* Top row: Topic + Info tooltip (3-dot button sits in top-right corner) */}
                    <Stack
                      direction="row"
                      spacing={0.5}
                      alignItems="center"
                      sx={{ minWidth: 0, pr: item.isOwner ? 4 : 0 }}
                    >
                      <Typography
                        variant="subtitle2"
                        fontWeight={600}
                        color="inherit"
                        sx={{ lineHeight: 1.4, wordBreak: "break-word" }}
                      >
                        {topicTags.length > 0 ? topicTags.join(", ") : item.topic}
                      </Typography>
                      <Tooltip
                        title={
                          <Stack spacing={0.25} sx={{ py: 0.25 }}>
                            {item.detail && (
                              <Typography variant="caption" color="inherit">
                                Details: {item.detail}
                              </Typography>
                            )}
                            <Typography variant="caption" color="inherit">
                              Uploaded by: {uploadedByLabel}
                            </Typography>
                          </Stack>
                        }
                        arrow
                        enterTouchDelay={0}
                      >
                        <IconButton
                          size="small"
                          aria-label={`Details for ${item.topic}`}
                          sx={{ color: "text.secondary", p: 0.25, flexShrink: 0 }}
                        >
                          <InfoOutlined sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    </Stack>

                    {/* Bottom row: Left = Open file, Right = AI actions / Process with AI */}
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: isQuestionMaterial
                          ? "1fr"
                          : "minmax(0, 1fr) minmax(0, 1fr)",
                        gap: 1.25,
                        alignItems: "center",
                      }}
                    >
                      <Box sx={{ display: "flex", "& > button": { width: "100%" } }}>
                        <MaterialViewerDialog
                          title={item.topic}
                          contentPath={`organisations/branches/${branchId}/classes/${classId}/study-materials/${item.id}/content`}
                        />
                      </Box>

                      {!isQuestionMaterial && (
                        <Stack spacing={0.75} alignItems="stretch" sx={{ minWidth: 0 }}>
                          {uiState !== "not-processed" && uiState !== "ready" && (
                            <Box sx={{ display: "flex", justifyContent: "center" }}>
                              <AiDocumentStatus state={uiState} progress={docStatus?.progress} />
                            </Box>
                          )}

                          {item.aiDocumentId && uiState === "ready" ? (
                            (count > 0 && onViewAiQuestions) || aiContext.hasManage ? (
                              <Button
                                size="small"
                                variant="outlined"
                                fullWidth
                                startIcon={<AutoAwesomeOutlined fontSize="small" />}
                                aria-haspopup="menu"
                                aria-expanded={aiMenu?.documentId === item.aiDocumentId}
                                onClick={(event) =>
                                  setAiMenu({
                                    anchorEl: event.currentTarget,
                                    documentId: item.aiDocumentId!,
                                    count,
                                  })
                                }
                                sx={{ whiteSpace: "nowrap" }}
                              >
                                AI actions
                              </Button>
                            ) : (
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                fontWeight={600}
                                textAlign="center"
                              >
                                {count} {count === 1 ? "question" : "questions"}
                              </Typography>
                            )
                          ) : (
                            !item.aiUnsupported &&
                            aiContext.hasManage &&
                            (!item.aiDocumentId || uiState === "failed") && (
                              <Button
                                size="small"
                                variant="outlined"
                                fullWidth
                                startIcon={
                                  processingMaterialId === item.id ? (
                                    <CircularProgress size={14} color="inherit" />
                                  ) : (
                                    <AutoAwesomeOutlined fontSize="small" />
                                  )
                                }
                                disabled={processingMaterialId === item.id}
                                onClick={() => void handleProcessForAi(item)}
                                sx={{ whiteSpace: "nowrap" }}
                              >
                                {processingMaterialId === item.id
                                  ? "Processing..."
                                  : uiState === "failed"
                                    ? "Retry AI"
                                    : "Process with AI"}
                              </Button>
                            )
                          )}
                        </Stack>
                      )}
                    </Box>

                    {!isQuestionMaterial && item.aiDocumentId && rowJob && (
                      <RowQuestionGenerationProgress
                        jobId={rowJob.jobId}
                        documentId={item.aiDocumentId}
                        startedInSession={rowJob.startedInSession}
                        onCompleted={handleDocJobCompleted}
                        onDismiss={handleDocJobDismissed}
                        onViewResults={onViewAiQuestions}
                      />
                    )}
                  </Stack>
                </Paper>
              );
            })}
            {!materialsPage?.items.length && (
              <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
                <Typography color="text.secondary">
                  No {labelSingular} found matching your filters.
                </Typography>
              </Paper>
            )}
          </Stack>

          <Menu
            anchorEl={actionMenu?.anchorEl ?? null}
            open={Boolean(actionMenu)}
            onClose={() => setActionMenu(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
          >
            <MenuItem
              onClick={() => {
                const target = actionMenu?.item;
                setActionMenu(null);
                if (target) openEditDialog(target);
              }}
            >
              <ListItemIcon>
                <EditOutlined fontSize="small" />
              </ListItemIcon>
              <ListItemText>Edit</ListItemText>
            </MenuItem>
            <MenuItem
              onClick={() => {
                const target = actionMenu?.item;
                setActionMenu(null);
                if (target) void handleToggleActive(target);
              }}
            >
              <ListItemIcon>
                {actionMenu?.item.isActive ? (
                  <ToggleOffOutlined fontSize="small" color="warning" />
                ) : (
                  <ToggleOnOutlined fontSize="small" color="success" />
                )}
              </ListItemIcon>
              <ListItemText>
                {actionMenu?.item.isActive ? "Deactivate" : "Activate"}
              </ListItemText>
            </MenuItem>
          </Menu>

          <Menu
            anchorEl={aiMenu?.anchorEl ?? null}
            open={Boolean(aiMenu)}
            onClose={() => setAiMenu(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
            transformOrigin={{ vertical: "top", horizontal: "left" }}
          >
            <Box sx={{ px: 2, py: 0.75 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={600}>
                Ready · {aiMenu?.count ?? 0} {aiMenu?.count === 1 ? "question" : "questions"}
              </Typography>
            </Box>
            <Divider />
            {aiMenu && aiMenu.count > 0 && onViewAiQuestions && (
              <MenuItem
                onClick={() => {
                  const docId = aiMenu.documentId;
                  setAiMenu(null);
                  onViewAiQuestions(docId);
                }}
              >
                <ListItemIcon>
                  <VisibilityOutlined fontSize="small" />
                </ListItemIcon>
                <ListItemText>View questions</ListItemText>
              </MenuItem>
            )}
            {aiMenu && aiContext.hasManage && (
              <MenuItem
                onClick={() => {
                  const docId = aiMenu.documentId;
                  setAiMenu(null);
                  setGenerateDocId(docId);
                }}
              >
                <ListItemIcon>
                  <AutoAwesomeOutlined fontSize="small" />
                </ListItemIcon>
                <ListItemText>
                  {aiMenu.count > 0 ? "Generate more" : "Generate questions"}
                </ListItemText>
              </MenuItem>
            )}
          </Menu>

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
        lockDocument
        className={className}
        onImmediateResults={(returned, docId) => {
          void refreshDocStatus(docId);
          setNotice(
            `Found ${returned.length} matching ${returned.length === 1 ? "question" : "questions"} in the AI bank.`,
          );
        }}
        onJobStarted={(jobId, docId) => {
          registerDocJob(jobId, docId);
          setLocalJobId(jobId);
          setLocalJobDocId(docId);
          onAiJobStarted?.(jobId, docId);
        }}
      />
        </>
      )}

      {isQuestionMaterial && activeSubjectId && shareDialogOpen && (
        <ShareQuestionsDialog
          key={shareInitialMode}
          open={shareDialogOpen}
          onClose={() => setShareDialogOpen(false)}
          branchId={branchId}
          classId={classId}
          subjectId={activeSubjectId}
          subjectName={subjects?.find((s) => s.subjectId === activeSubjectId)?.subjectName}
          academicSessionId={academicSessionId}
          defaultGroupType={groupType}
          defaultGroupId={groupId}
          initialDeliveryMode={shareInitialMode}
          selectedQuestions={[
            ...selectedAiQuestions.map(
              (q): BuilderQuestionItem => ({
                sourceType: "ai",
                questionId: q.id,
                questionText: q.question,
                questionType: q.question_type,
                sourceUpdatedAt: q.updated_at,
                marks: 1,
              }),
            ),
            ...selectedBankQuestions.map(
              (b): BuilderQuestionItem => ({
                sourceType: "bank",
                questionId: b.id,
                questionText: b.questionText,
                questionType: b.questionType,
                marks: b.defaultMarks,
              }),
            ),
          ]}
          onChangeQuestions={(nextItems) => {
            const aiIds = new Set(
              nextItems.filter((i) => i.sourceType === "ai").map((i) => i.questionId),
            );
            const bankIds = new Set(
              nextItems.filter((i) => i.sourceType === "bank").map((i) => i.questionId),
            );
            setSelectedAiState({
              key: selectionContextKey,
              questions: selectedAiQuestions.filter((q) => aiIds.has(q.id)),
              bankQuestions: selectedBankQuestions.filter((b) => bankIds.has(b.id)),
            });
          }}
          onSuccess={(created, published) => {
            setShareDialogOpen(false);
            setSelectedAiState({ key: selectionContextKey, questions: [], bankQuestions: [] });
            setSharedRefreshKey((k) => k + 1);
            const targetNames = created.targets
              .map((t) => `${t.groupType === "sections" ? "Section" : "Batch"} ${t.groupName}`)
              .join(", ");
            setNotice(
              published
                ? `Shared "${created.assessmentName}" (${created.questionCount} questions) with ${targetNames || "selected group(s)"}.`
                : `Saved draft "${created.assessmentName}" (${created.questionCount} questions).`,
            );
            setQuestionSubtab("shared");
          }}
        />
      )}
    </Stack>
  );
}
