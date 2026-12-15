"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useSearchParams } from "next/navigation";
import { extractErrorMessage, readApi } from "@/lib/api";

export interface UseApiOptions {
  maxAgeMs?: number;
  fallbackError?: string;
}

export interface UseApiResult<T> {
  data: T | null;
  setData: Dispatch<SetStateAction<T | null>>;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

interface ApiState<T> {
  key: string | null;
  data: T | null;
  error: string | null;
}

export function useApi<T>(path: string | null, options?: UseApiOptions): UseApiResult<T> {
  const searchParams = useSearchParams();
  const roleId = searchParams.get("role");
  const orgId = searchParams.get("org");
  const branchId = searchParams.get("branch");
  const maxAgeMs = options?.maxAgeMs ?? 0;
  const fallbackError = options?.fallbackError ?? "Could not load data.";
  const [revision, setRevision] = useState(0);
  const contextScope = `${roleId ?? ""}:${orgId ?? ""}:${branchId ?? ""}`;
  const currentKey = path ? `${contextScope}\0${path}\0${revision}` : null;
  const [state, setState] = useState<ApiState<T>>({ key: null, data: null, error: null });

  const reload = useCallback((): void => {
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!path || !currentKey) return;
    let active = true;
    void readApi<T>(path, maxAgeMs, { roleId, orgId, branchId })
      .then((result) => {
        if (active) setState({ key: currentKey, data: result, error: null });
      })
      .catch((reason: unknown) => {
        if (active) setState({ key: currentKey, data: null, error: extractErrorMessage(reason, fallbackError) });
      });
    return () => {
      active = false;
    };
  }, [path, currentKey, maxAgeMs, fallbackError, roleId, orgId, branchId]);

  const setData: Dispatch<SetStateAction<T | null>> = useCallback((updater) => {
    setState((prev) => ({
      key: currentKey,
      data: typeof updater === "function" ? (updater as (current: T | null) => T | null)(prev.data) : updater,
      error: prev.error,
    }));
  }, [currentKey]);

  const settled = currentKey !== null && state.key === currentKey;
  return {
    data: settled ? state.data : null,
    setData,
    loading: currentKey !== null && !settled,
    error: settled ? state.error : null,
    reload,
  };
}
