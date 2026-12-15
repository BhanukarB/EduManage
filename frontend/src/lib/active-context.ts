"use client";

import { createContext, createElement, useContext, useEffect, type ReactElement, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { Assignment } from "@/types/domain";

export interface PickerRequest {
  title: string;
  subtitle?: string;
  candidates: Assignment[];
  onSelect: (assignment: Assignment) => void;
}

export interface NotificationTargetInput {
  title: string | null;
  org_id: string;
  metadata: Record<string, unknown> | null;
}

export interface WorkspaceContextValue {
  assignments: Assignment[];
  userKey?: string;
  isMultiRole: boolean;
  selectedAssignment: Assignment | null;
  orgNames: Record<string, string>;
  navigateToTask: (taskId: string) => void;
  navigateToHref: (href: string, assignment?: Assignment) => void;
  openNotification: (item: NotificationTargetInput, fallbackQuery: string) => string | null;
  openContextSwitcher: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceContextProvider({
  value,
  children,
}: {
  value: WorkspaceContextValue;
  children: ReactNode;
}): ReactElement {
  return createElement(WorkspaceContext.Provider, { value }, children);
}

export function useWorkspaceContext(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}

export function useActiveContextQuery(): string {
  const params = useSearchParams();
  const context = new URLSearchParams();
  for (const key of ["role", "org", "branch"]) {
    const value = params.get(key);
    if (value) context.set(key, value);
  }
  const query = context.toString();
  return query ? `?${query}` : "";
}

export function withQueryParam(contextQuery: string, key: string, value: string): string {
  const params = new URLSearchParams(contextQuery.startsWith("?") ? contextQuery.slice(1) : contextQuery);
  params.set(key, value);
  return `?${params.toString()}`;
}

const dirtySources = new Map<symbol, string>();

export function getActiveDirtyLabel(): string | null {
  for (const label of dirtySources.values()) return label;
  return null;
}

export function useRegisterUnsavedChanges(isDirty: boolean, label = "this page"): void {
  useEffect(() => {
    if (!isDirty) return;
    const token = Symbol(label);
    dirtySources.set(token, label);
    let currentUrl = window.location.href;
    let ignoringPop = false;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = "";
    };
    const handlePopState = (): void => {
      if (ignoringPop) {
        ignoringPop = false;
        return;
      }
      const confirmed = window.confirm(`You have unsaved changes in ${label}. Leave this page?`);
      if (confirmed) {
        currentUrl = window.location.href;
        return;
      }
      ignoringPop = true;
      window.history.pushState(null, "", currentUrl);
      ignoringPop = false;
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("popstate", handlePopState);
    return () => {
      dirtySources.delete(token);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isDirty, label]);
}
