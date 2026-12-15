import type { Assignment } from "../types/domain";

export type ResponsibilityGroup = "teaching" | "branch" | "institute";

export interface ContextTuple {
  roleId?: string | null;
  orgId?: string | null;
  branchId?: string | null;
}

export interface WorkspaceTaskDefinition {
  id: string;
  label: string;
  subtitle: string;
  group: ResponsibilityGroup;
  requiredRole: "teacher" | "branch_manager" | "org_admin";
  pathname: string;
  extraParams?: Record<string, string>;
}

export interface RecentWorkspaceItem {
  taskId: string;
  label: string;
  group: ResponsibilityGroup;
  href: string;
  orgId: string | null;
  branchId: string | null;
  branchName: string | null;
  visitedAt: number;
}

export type ExplicitContextValidation =
  | { status: "none" }
  | { status: "valid"; assignment: Assignment; matches: Assignment[] }
  | { status: "ambiguous"; matches: Assignment[] }
  | { status: "invalid"; reason: string };

export type TaskResolutionResult =
  | { status: "resolved"; assignment: Assignment }
  | { status: "ambiguous"; reason: "cross-org" | "branch-unavailable" | "multiple-matches"; candidates: Assignment[] }
  | { status: "invalid"; reason: string };

export const RESPONSIBILITY_META: Record<ResponsibilityGroup, {
  label: string;
  shortLabel: string;
  roleName: "teacher" | "branch_manager" | "org_admin";
}> = {
  teaching: { label: "Teaching", shortLabel: "Teaching", roleName: "teacher" },
  branch: { label: "Branch Management", shortLabel: "Branch", roleName: "branch_manager" },
  institute: { label: "Institute Administration", shortLabel: "Institute", roleName: "org_admin" },
};

const TASK_SPECS: readonly [string, string, string, ResponsibilityGroup, string, Record<string, string>?][] = [
  ["teaching:overview", "Teaching Overview", "Today's classes and schedule", "teaching", "/dashboard", { workspace: "teaching" }],
  ["teaching:classes", "My Teaching Classes", "View all classes & schedule", "teaching", "/classes"],
  ["teaching:attendance", "Take Attendance", "Mark who is present today", "teaching", "/classes", { task: "attendance" }],
  ["teaching:study-notes", "Study Notes", "Upload notes for students", "teaching", "/classes", { task: "study-material", action: "upload" }],
  ["teaching:ai-questions", "AI Questions", "Create questions from your notes", "teaching", "/classes", { task: "question-material", action: "generate" }],
  ["teaching:tests", "Tests", "Set a quiz, homework or test", "teaching", "/classes", { task: "assessments", action: "create" }],
  ["branch:overview", "Branch Overview", "Branch summary and quick stats", "branch", "/dashboard", { workspace: "branch" }],
  ["branch:students", "Students", "Enrol and manage branch students", "branch", "/students"],
  ["branch:classes", "Manage Classes", "Classes, sections and batches", "branch", "/classes"],
  ["branch:staff", "Branch Staff", "Manage staff at this branch", "branch", "/staff"],
  ["branch:timings", "Teachers & Timings", "Class schedules and timings", "branch", "/timings"],
  ["branch:subjects", "Subjects & Syllabus", "Branch subjects and syllabus", "branch", "/subjects"],
  ["institute:overview", "Institute Overview", "Organisation summary and setup", "institute", "/dashboard", { workspace: "institute" }],
  ["institute:branches", "Branches", "Create and manage branches", "institute", "/branches"],
  ["institute:staff", "All Staff & Responsibilities", "Appoint managers and staff roles", "institute", "/members"],
  ["institute:academic-years", "Academic Years", "Manage academic sessions", "institute", "/academic-sessions"],
  ["institute:subjects", "Subject Catalogue", "Organisation-wide subjects", "institute", "/subjects"],
  ["institute:website", "My Website", "Edit public institute page", "institute", "/org-page"],
];

export const WORKSPACE_TASKS: Record<string, WorkspaceTaskDefinition> = Object.fromEntries(
  TASK_SPECS.map(([id, label, subtitle, group, pathname, extraParams]) => [
    id,
    { id, label, subtitle, group, requiredRole: RESPONSIBILITY_META[group].roleName, pathname, extraParams },
  ]),
);

export function assignmentKey(assignment: Pick<Assignment, "roleId" | "orgId" | "branchId">): string {
  return `${assignment.roleId}:${assignment.orgId ?? ""}:${assignment.branchId ?? ""}`;
}

export function isMultiRoleAssignments(assignments: Assignment[]): boolean {
  return new Set(assignments.filter((item) => item.name !== "super_admin").map((item) => item.roleId)).size > 1;
}

export function responsibilityGroupForRole(roleName?: string | null): ResponsibilityGroup | null {
  if (roleName === "teacher") return "teaching";
  if (roleName === "branch_manager") return "branch";
  if (roleName === "org_admin") return "institute";
  return null;
}

function buildContextParams(
  assignment: Pick<Assignment, "roleId" | "orgId" | "branchId">,
  extraParams?: Record<string, string>,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("role", assignment.roleId);
  if (assignment.orgId) params.set("org", assignment.orgId);
  if (assignment.branchId) params.set("branch", assignment.branchId);
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) params.set(key, value);
  }
  return params;
}

export function buildContextQuery(assignment: Pick<Assignment, "roleId" | "orgId" | "branchId">): string {
  return `?${buildContextParams(assignment).toString()}`;
}

export function buildTaskHref(task: WorkspaceTaskDefinition, assignment: Assignment): string {
  return `${task.pathname}?${buildContextParams(assignment, task.extraParams).toString()}`;
}

export function validateExplicitContext(
  assignments: Assignment[],
  requested: { roleId?: string; orgId?: string; branchId?: string },
): ExplicitContextValidation {
  if (!requested.roleId && !requested.orgId && !requested.branchId) return { status: "none" };

  const matches = assignments.filter((item) =>
    (!requested.roleId || item.roleId === requested.roleId)
    && (!requested.orgId || item.orgId === requested.orgId)
    && (!requested.branchId || item.branchId === requested.branchId),
  );

  if (matches.length === 0) {
    return { status: "invalid", reason: "The requested role, organisation, or branch assignment is invalid or no longer available." };
  }
  if (requested.roleId && !requested.branchId && matches.length > 1 && matches.every((item) => Boolean(item.branchId))) {
    return { status: "ambiguous", matches };
  }
  return { status: "valid", assignment: matches[0], matches };
}

export function resolveTaskAssignment(options: {
  assignments: Assignment[];
  requiredRole: string;
  current?: ContextTuple;
  explicit?: { orgId?: string | null; branchId?: string | null };
  remembered?: { branchId?: string | null; assignmentKey?: string | null };
}): TaskResolutionResult {
  const { assignments, requiredRole, current, explicit, remembered } = options;
  const roleCandidates = assignments.filter((item) => item.name === requiredRole);
  if (roleCandidates.length === 0) {
    return { status: "invalid", reason: "You do not have an authorised assignment for this responsibility." };
  }

  let candidates = roleCandidates;
  if (explicit?.orgId || explicit?.branchId) {
    candidates = roleCandidates.filter((item) =>
      (!explicit.orgId || item.orgId === explicit.orgId)
      && (!explicit.branchId || item.branchId === explicit.branchId),
    );
    if (candidates.length === 0) {
      return { status: "invalid", reason: "You do not have an active assignment for the requested organisation or branch." };
    }
    if (candidates.length === 1) return { status: "resolved", assignment: candidates[0] };
  }

  if (!explicit?.orgId && current?.orgId) {
    const orgCandidates = candidates.filter((item) => item.orgId === current.orgId);
    if (orgCandidates.length === 0) return { status: "ambiguous", reason: "cross-org", candidates };
    candidates = orgCandidates;
  }

  if (!explicit?.branchId && current?.branchId) {
    if (requiredRole === "org_admin") {
      const orgAdminMatch = candidates.find((item) => !item.branchId);
      if (orgAdminMatch) return { status: "resolved", assignment: orgAdminMatch };
    } else {
      const branchMatch = candidates.find((item) => item.branchId === current.branchId);
      if (branchMatch) return { status: "resolved", assignment: branchMatch };
      return { status: "ambiguous", reason: "branch-unavailable", candidates };
    }
  }

  const rememberedMatch = (remembered?.assignmentKey && candidates.find((item) => assignmentKey(item) === remembered.assignmentKey))
    || (remembered?.branchId && candidates.find((item) => item.branchId === remembered.branchId));
  if (rememberedMatch) return { status: "resolved", assignment: rememberedMatch };

  if (candidates.length === 1) return { status: "resolved", assignment: candidates[0] };
  return { status: "ambiguous", reason: "multiple-matches", candidates };
}

const PREF_PREFIX = "cm_pref_v2";
const RECENT_PREFIX = "cm_recent_v2";

function safeStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}

export function getScopedRememberedBranch(userKey: string | undefined, orgId: string | null | undefined, roleId: string): string | null {
  const storage = safeStorage();
  if (!storage || !userKey || !orgId) return null;
  return storage.getItem(`${PREF_PREFIX}:${userKey}:${orgId}:role:${roleId}:branch`) || null;
}

export function setScopedRememberedBranch(userKey: string | undefined, orgId: string | null | undefined, roleId: string, branchId: string | null): void {
  const storage = safeStorage();
  if (!storage || !userKey || !orgId) return;
  const key = `${PREF_PREFIX}:${userKey}:${orgId}:role:${roleId}:branch`;
  if (branchId) storage.setItem(key, branchId);
  else storage.removeItem(key);
}

export function getRecentWorkspaceItems(userKey: string | undefined, orgId?: string | null): RecentWorkspaceItem[] {
  const storage = safeStorage();
  if (!storage || !userKey) return [];
  try {
    const parsed = JSON.parse(storage.getItem(`${RECENT_PREFIX}:${userKey}`) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RecentWorkspaceItem =>
      Boolean(item && typeof item === "object" && typeof item.taskId === "string" && typeof item.href === "string")
      && (!orgId || item.orgId === orgId),
    );
  } catch {
    return [];
  }
}

export function recordRecentWorkspaceItem(userKey: string | undefined, item: RecentWorkspaceItem): void {
  const storage = safeStorage();
  if (!storage || !userKey) return;
  try {
    const existing = getRecentWorkspaceItems(userKey);
    const filtered = existing.filter(
      (entry) => !(entry.taskId === item.taskId && entry.orgId === item.orgId && entry.branchId === item.branchId),
    );
    storage.setItem(`${RECENT_PREFIX}:${userKey}`, JSON.stringify([item, ...filtered].slice(0, 8)));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearLegacyContextStorage(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith("cm_context_")) storage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
}
