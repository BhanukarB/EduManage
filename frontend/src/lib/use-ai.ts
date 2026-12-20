"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useActiveContextQuery } from "@/lib/active-context";
import {
  AiApiError,
  fetchAiActorContext,
  getAiDocumentStatus,
  getAiJob,
  listAiQuestions,
  retryAiJob,
  type AiActorContext,
  type AiDocumentStatusResponse,
  type AiJobDto,
  type QuestionDto,
  type QuestionListQuery,
} from "@/lib/ai-api";
import { extractErrorMessage } from "@/lib/api";

export interface UseAiContextResult {
  context: AiActorContext | null;
  loading: boolean;
  error: string | null;
  permissionDenied: boolean;
  hasRead: boolean;
  hasManage: boolean;
  hasVerify: boolean;
  hasChat: boolean;
  reload: () => void;
}

export function useAiContext(): UseAiContextResult {
  const contextQuery = useActiveContextQuery();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    key: string;
    context: AiActorContext | null;
    error: string | null;
    permissionDenied: boolean;
  }>({
    key: "",
    context: null,
    error: null,
    permissionDenied: false,
  });

  const currentKey = `${contextQuery}\0${revision}`;

  const reload = useCallback((): void => {
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAiActorContext()
      .then((result) => {
        if (!active) return;
        setState({
          key: currentKey,
          context: result,
          error: null,
          permissionDenied: false,
        });
      })
      .catch((reason: unknown) => {
        if (!active) return;
        const message = extractErrorMessage(reason, "Could not load AI permissions.");
        const denied =
          reason instanceof AiApiError
            ? reason.status === 403
            : /permission|forbidden/i.test(message);
        setState({
          key: currentKey,
          context: null,
          error: denied ? null : message,
          permissionDenied: denied,
        });
      });
    return () => {
      active = false;
    };
  }, [currentKey]);

  const settled = state.key === currentKey;
  const permissions = settled && state.context ? state.context.permissions : [];

  return {
    context: settled ? state.context : null,
    loading: !settled,
    error: settled ? state.error : null,
    permissionDenied: settled ? state.permissionDenied : false,
    hasRead: permissions.includes("ai_read"),
    hasManage: permissions.includes("ai_manage"),
    hasVerify: permissions.includes("ai_verify"),
    hasChat: permissions.includes("ai_chat"),
    reload,
  };
}

export interface UseAiDocumentStatusResult {
  status: AiDocumentStatusResponse | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useAiDocumentStatus(
  documentId: string | null,
  pollWhileActive = true,
): UseAiDocumentStatusResult {
  const contextQuery = useActiveContextQuery();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    key: string | null;
    status: AiDocumentStatusResponse | null;
    error: string | null;
  }>({ key: null, status: null, error: null });

  const currentKey = documentId ? `${contextQuery}\0${documentId}\0${revision}` : null;

  const reload = useCallback((): void => {
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!documentId || !currentKey) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = async (): Promise<void> => {
      try {
        const result = await getAiDocumentStatus(documentId);
        if (!active) return;
        setState({ key: currentKey, status: result, error: null });
        if (pollWhileActive && (result.processingStatus === 0 || result.processingStatus === 1)) {
          timer = setTimeout(() => void load(), 4000);
        }
      } catch (reason: unknown) {
        if (!active) return;
        setState({
          key: currentKey,
          status: null,
          error: extractErrorMessage(reason, "Could not load document AI status."),
        });
      }
    };

    void load();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [documentId, currentKey, pollWhileActive]);

  const settled = currentKey !== null && state.key === currentKey;
  return {
    status: settled ? state.status : null,
    loading: currentKey !== null && !settled,
    error: settled ? state.error : null,
    reload,
  };
}

export interface UseAiJobPollingResult {
  job: AiJobDto | null;
  polling: boolean;
  retrying: boolean;
  error: string | null;
  retry: () => Promise<void>;
}

export function useAiJobPolling(
  jobId: string | null,
  onCompleted?: (job: AiJobDto) => void,
): UseAiJobPollingResult {
  const [job, setJob] = useState<AiJobDto | null>(null);
  const [polling, setPolling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const onCompletedRef = useRef(onCompleted);
  useEffect(() => {
    onCompletedRef.current = onCompleted;
  }, [onCompleted]);

  useEffect(() => {
    if (!jobId) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delayMs = 3500;
    let notifiedCompletion = false;

    const poll = async (): Promise<void> => {
      if (!active) return;
      setPolling(true);
      try {
        const current = await getAiJob(jobId);
        if (!active) return;
        setJob(current);
        setError(null);

        if (current.status === 2) {
          setPolling(false);
          if (!notifiedCompletion) {
            notifiedCompletion = true;
            onCompletedRef.current?.(current);
          }
          return;
        }
        if (current.status === 3) {
          setPolling(false);
          return;
        }

        delayMs = Math.min(10000, Math.round(delayMs * 1.25));
        timer = setTimeout(() => void poll(), delayMs);
      } catch (reason: unknown) {
        if (!active) return;
        setError(extractErrorMessage(reason, "Could not check generation job status."));
        setPolling(false);
      }
    };

    void poll();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId, pollTick]);

  const retry = useCallback(async (): Promise<void> => {
    if (!jobId || retrying) return;
    setRetrying(true);
    setError(null);
    try {
      await retryAiJob(jobId);
      setPollTick((v) => v + 1);
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "Could not retry generation job."));
    } finally {
      setRetrying(false);
    }
  }, [jobId, retrying]);

  return {
    job: jobId ? job : null,
    polling: jobId ? polling : false,
    retrying,
    error: jobId ? error : null,
    retry,
  };
}

export interface UseAiQuestionsResult {
  questions: QuestionDto[];
  total: number;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  reload: () => void;
  updateQuestion: (
    questionId: string,
    updater: (question: QuestionDto) => QuestionDto | null,
  ) => void;
}

export function useAiQuestions(
  query: QuestionListQuery,
  enabled: boolean,
): UseAiQuestionsResult {
  const contextQuery = useActiveContextQuery();
  const [revision, setRevision] = useState(0);
  const [debouncedKeyword, setDebouncedKeyword] = useState(query.keyword ?? "");
  const [state, setState] = useState<{
    key: string | null;
    questions: QuestionDto[];
    total: number;
    error: string | null;
    errorStatus: number | null;
  }>({
    key: null,
    questions: [],
    total: 0,
    error: null,
    errorStatus: null,
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(query.keyword ?? "");
    }, 300);
    return () => clearTimeout(timer);
  }, [query.keyword]);

  const reload = useCallback((): void => {
    setRevision((value) => value + 1);
  }, []);

  const currentKey = enabled
    ? JSON.stringify([
        contextQuery,
        revision,
        query.documentId,
        query.documentIds,
        query.topicId,
        query.questionType,
        query.difficulty,
        query.gradeLevel,
        query.language,
        query.verificationStatus,
        debouncedKeyword,
        query.limit,
        query.offset,
      ])
    : null;

  const updateQuestion = useCallback(
    (
      questionId: string,
      updater: (question: QuestionDto) => QuestionDto | null,
    ): void => {
      setState((prev) => {
        if (prev.key !== currentKey) return prev;
        let changed = false;
        let removed = false;
        const nextQuestions: QuestionDto[] = [];
        for (const item of prev.questions) {
          if (item.id !== questionId) {
            nextQuestions.push(item);
            continue;
          }
          changed = true;
          const updated = updater(item);
          if (updated === null) {
            removed = true;
          } else {
            nextQuestions.push(updated);
          }
        }
        if (!changed) return prev;
        return {
          ...prev,
          questions: nextQuestions,
          total: removed ? Math.max(0, prev.total - 1) : prev.total,
        };
      });
    },
    [currentKey],
  );

  useEffect(() => {
    if (!enabled || !currentKey) return;

    const controller = new AbortController();

    void listAiQuestions(
      {
        documentId: query.documentId,
        documentIds: query.documentIds,
        topicId: query.topicId,
        questionType: query.questionType,
        difficulty: query.difficulty,
        gradeLevel: query.gradeLevel,
        language: query.language,
        verificationStatus: query.verificationStatus,
        keyword: debouncedKeyword,
        limit: query.limit,
        offset: query.offset,
      },
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setState({
          key: currentKey,
          questions: result.questions,
          total: result.total,
          error: null,
          errorStatus: null,
        });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const status = reason instanceof AiApiError ? reason.status : null;
        setState({
          key: currentKey,
          questions: [],
          total: 0,
          error: extractErrorMessage(reason, "Could not load AI questions."),
          errorStatus: status,
        });
      });

    return () => {
      controller.abort();
    };
  }, [
    enabled,
    currentKey,
    query.documentId,
    query.documentIds,
    query.topicId,
    query.questionType,
    query.difficulty,
    query.gradeLevel,
    query.language,
    query.verificationStatus,
    debouncedKeyword,
    query.limit,
    query.offset,
  ]);

  const settled = currentKey !== null && state.key === currentKey;
  return {
    questions: settled ? state.questions : [],
    total: settled ? state.total : 0,
    loading: currentKey !== null && !settled,
    error: settled ? state.error : null,
    errorStatus: settled ? state.errorStatus : null,
    reload,
    updateQuestion,
  };
}
