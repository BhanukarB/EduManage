import type { Assignment } from "../types/domain";

export type ResponsibilityGroup = "teaching" | "branch" | "institute" | "learning" | "platform";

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
  requiredRole: "teacher" | "branch_manager" | "org_admin" | "student" | "super_admin";
  pathname: string;
  extraParams?: Record<string, string>;
}

export interface RecentWorkspaceItem {
  taskId: string;
  label: string;
  group: ResponsibilityGroup;
  href: string;
  assignmentKey: string;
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
  roleName: "teacher" | "branch_manager" | "org_admin" | "student" | "super_admin";
}> = {
  teaching: { label: "Teaching", shortLabel: "Teaching", roleName: "teacher" },
  branch: { label: "Branch Management", shortLabel: "Branch", roleName: "branch_manager" },
  institute: { label: "Institute Administration", shortLabel: "Institute", roleName: "org_admin" },
  learning: { label: "Learning", shortLabel: "Learning", roleName: "student" },
  platform: { label: "Platform Admin", shortLabel: "Platform", roleName: "super_admin" },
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
  ["branch:add-student", "Add Student", "Enrol a new student", "branch", "/students", { action: "add" }],
  ["branch:classes", "Manage Classes", "Classes, sections and batches", "branch", "/classes"],
  ["branch:staff", "Branch Staff", "Manage staff at this branch", "branch", "/staff"],
  ["branch:timings", "Teachers & Timings", "Class schedules and timings", "branch", "/timings"],
  ["branch:subjects", "Subjects & Syllabus", "Branch subjects and syllabus", "branch", "/subjects"],
  ["institute:overview", "Institute Overview", "Organisation summary and setup", "institute", "/dashboard", { workspace: "institute" }],
  ["institute:branches", "Branches", "Create and manage branches", "institute", "/branches"],
  ["institute:add-branch", "Add Branch", "Create a new branch", "institute", "/branches", { action: "add" }],
  ["institute:staff", "All Staff & Responsibilities", "Appoint managers and staff roles", "institute", "/members"],
  ["institute:appoint-manager", "Appoint Branch Manager", "Assign a manager to a branch", "institute", "/members", { action: "appoint-manager" }],
  ["institute:academic-years", "Academic Years", "Manage academic sessions", "institute", "/academic-sessions"],
  ["institute:subjects", "Subject Catalogue", "Organisation-wide subjects", "institute", "/subjects"],
  ["institute:website", "My Website", "Edit public institute page", "institute", "/org-page"],
  ["learning:overview", "Learning Overview", "Your enrolled classes & updates", "learning", "/dashboard", { workspace: "learning" }],
  ["learning:classes", "My Enrolled Classes", "View classes, notes and tests", "learning", "/my-classes"],
  ["platform:organisations", "Organisations", "Manage institutes on EdBook", "platform", "/organisations"],
  ["platform:role-manager", "Role Manager", "Manage roles and permissions", "platform", "/role-manager"],
];

export const WORKSPACE_TASKS: Record<string, WorkspaceTaskDefinition> = Object.fromEntries(
  TASK_SPECS.map(([id, label, subtitle, group, pathname, extraParams]) => [
    id,
    { id, label, subtitle, group, requiredRole: RESPONSIBILITY_META[group].roleName, pathname, extraParams },
  ]),
);

const TEACHER_TABS = new Set(["attendance", "study-material", "question-material", "assessments", "syllabus"]);
const TRANSIENT_ACTIONS = new Set(["add", "create", "upload", "generate", "appoint-manager"]);

export function assignmentKey(assignment: Pick<Assignment, "roleId" | "orgId" | "branchId">): string {
  return `${assignment.roleId}:${assignment.orgId ?? ""}:${assignment.branchId ?? ""}`;
}

export function deduplicateAssignments(assignments: Assignment[]): Assignment[] {
  const seen = new Set<string>();
  const unique: Assignment[] = [];
  for (const item of assignments) {
    const key = assignmentKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(item);
    }
  }
  return unique;
}

export function isMultiRoleAssignments(assignments: Assignment[]): boolean {
  return new Set(deduplicateAssignments(assignments).map((item) => item.roleId)).size > 1;
}

export function responsibilityGroupForRole(roleName?: string | null): ResponsibilityGroup | null {
  if (roleName === "teacher") return "teaching";
  if (roleName === "branch_manager") return "branch";
  if (roleName === "org_admin") return "institute";
  if (roleName === "student") return "learning";
  if (roleName === "super_admin") return "platform";
  return null;
}

export function inferRouteRoles(pathname: string, params: URLSearchParams): string[] | null {
  if (pathname === "/my-classes") return ["student"];
  if (pathname === "/organisations" || pathname === "/role-manager") return ["super_admin"];
  if (/^\/classes\/[^/]+\/(sections|batches)\/[^/]+\/students$/.test(pathname)) {
    const tab = params.get("tab");
    if (tab && TEACHER_TABS.has(tab)) return ["teacher"];
    return ["teacher", "branch_manager"];
  }
  if (pathname === "/classes") {
    if (params.get("task")) return ["teacher"];
    return ["teacher", "branch_manager"];
  }
  if (/^\/classes\/[^/]+/.test(pathname)) return ["branch_manager"];
  if (pathname === "/students" || pathname === "/staff" || pathname === "/timings") return ["branch_manager"];
  if (/^\/branches\/[^/]+$/.test(pathname)) return ["branch_manager", "org_admin"];
  if (pathname === "/branches" || pathname === "/members" || pathname === "/academic-sessions" || pathname === "/org-page") {
    return ["org_admin"];
  }
  if (pathname === "/subjects") return ["branch_manager", "org_admin"];
  if (pathname === "/dashboard") {
    const workspace = params.get("workspace");
    if (workspace === "teaching") return ["teacher"];
    if (workspace === "branch") return ["branch_manager"];
    if (workspace === "institute") return ["org_admin"];
    if (workspace === "learning") return ["student"];
    if (workspace === "platform") return ["super_admin"];
  }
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

  const unique = deduplicateAssignments(assignments);
  const matches = unique.filter((item) =>
    (!requested.roleId || item.roleId === requested.roleId)
    && (!requested.orgId || item.orgId === requested.orgId)
    && (!requested.branchId || item.branchId === requested.branchId),
  );

  if (matches.length === 0) {
    return { status: "invalid", reason: "The requested role, organisation, or branch assignment is invalid or no longer available." };
  }
  if (matches.length > 1) {
    return { status: "ambiguous", matches };
  }
  return { status: "valid", assignment: matches[0], matches };
}

export type RouteContextResolution =
  | { status: "resolved"; assignment: Assignment }
  | { status: "ambiguous"; candidates: Assignment[] }
  | { status: "invalid"; reason: string }
  | { status: "none" };

export function resolveRouteContext(options: {
  assignments: Assignment[];
  pathname: string;
  searchParams: URLSearchParams;
  requested: { roleId?: string; orgId?: string; branchId?: string };
  remembered?: { lastBranchId?: string | null; branchId?: string | null };
}): RouteContextResolution {
  const unique = deduplicateAssignments(options.assignments);
  const validation = validateExplicitContext(unique, options.requested);
  const inferredRoles = inferRouteRoles(options.pathname, options.searchParams);

  if (validation.status === "invalid") {
    return { status: "invalid", reason: validation.reason };
  }

  if (validation.status === "valid") {
    if (inferredRoles && !inferredRoles.includes(validation.assignment.name)) {
      return {
        status: "invalid",
        reason: "The requested role is not authorised for this page.",
      };
    }
    return { status: "resolved", assignment: validation.assignment };
  }

  if (validation.status === "ambiguous") {
    const narrowed = inferredRoles
      ? validation.matches.filter((item) => inferredRoles.includes(item.name))
      : validation.matches;
    if (narrowed.length === 0) {
      return { status: "invalid", reason: "The requested role is not authorised for this page." };
    }
    if (narrowed.length === 1) {
      return { status: "resolved", assignment: narrowed[0] };
    }
    return { status: "ambiguous", candidates: narrowed };
  }

  // validation.status === "none"
  if (inferredRoles && inferredRoles.length === 1) {
    const res = resolveTaskAssignment({
      assignments: unique,
      requiredRole: inferredRoles[0],
      remembered: options.remembered,
    });
    if (res.status === "resolved") return { status: "resolved", assignment: res.assignment };
    if (res.status === "ambiguous") return { status: "ambiguous", candidates: res.candidates };
    return { status: "invalid", reason: res.reason };
  }

  if (inferredRoles && inferredRoles.length > 1) {
    const matches = unique.filter((item) => inferredRoles.includes(item.name));
    if (matches.length === 0) {
      return { status: "invalid", reason: "You do not have an authorised assignment for this page." };
    }
    if (matches.length === 1) return { status: "resolved", assignment: matches[0] };
    return { status: "ambiguous", candidates: matches };
  }

  return { status: "none" };
}

export function resolveTaskAssignment(options: {
  assignments: Assignment[];
  requiredRole: string;
  current?: ContextTuple;
  explicit?: { orgId?: string | null; branchId?: string | null };
  remembered?: { lastBranchId?: string | null; branchId?: string | null; assignmentKey?: string | null };
}): TaskResolutionResult {
  const { assignments, requiredRole, current, explicit, remembered } = options;
  const roleCandidates = deduplicateAssignments(assignments).filter((item) => item.name === requiredRole);
  if (roleCandidates.length === 0) {
    return { status: "invalid", reason: "You do not have an authorised assignment for this responsibility." };
  }

  let candidates = roleCandidates;
  // 1. Explicit destination context.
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

  // 2. Current valid organisation and branch.
  if (!explicit?.orgId && current?.orgId) {
    const orgCandidates = candidates.filter((item) => item.orgId === current.orgId);
    if (orgCandidates.length === 0) return { status: "ambiguous", reason: "cross-org", candidates };
    candidates = orgCandidates;
  }

  const isOrgScopedRole = requiredRole === "org_admin" || requiredRole === "super_admin";
  if (!explicit?.branchId && current?.branchId) {
    if (isOrgScopedRole) {
      const orgAdminMatches = candidates.filter((item) => !item.branchId);
      if (orgAdminMatches.length === 1) return { status: "resolved", assignment: orgAdminMatches[0] };
    } else {
      const branchMatch = candidates.find((item) => item.branchId === current.branchId);
      if (branchMatch) return { status: "resolved", assignment: branchMatch };
      return { status: "ambiguous", reason: "branch-unavailable", candidates };
    }
  }

  // 3. Last working branch within the same organisation, when valid (never for org-scoped roles).
  if (!isOrgScopedRole && !explicit?.branchId && remembered?.lastBranchId) {
    const lastBranchMatch = candidates.find((item) => item.branchId === remembered.lastBranchId);
    if (lastBranchMatch) return { status: "resolved", assignment: lastBranchMatch };
  }

  // 4. Valid role-specific remembered preference.
  if (!isOrgScopedRole) {
    const rememberedMatch = (remembered?.assignmentKey && candidates.find((item) => assignmentKey(item) === remembered.assignmentKey))
      || (remembered?.branchId && candidates.find((item) => item.branchId === remembered.branchId));
    if (rememberedMatch) return { status: "resolved", assignment: rememberedMatch };
  }

  // 5. Unique available assignment.
  if (candidates.length === 1) return { status: "resolved", assignment: candidates[0] };

  // 6. User selection when ambiguity remains.
  return { status: "ambiguous", reason: "multiple-matches", candidates };
}

export function sanitizeRecentHref(href: string): string {
  try {
    const url = new URL(href, "http://localhost");
    const action = url.searchParams.get("action");
    if (action && TRANSIENT_ACTIONS.has(action)) url.searchParams.delete("action");
    return url.pathname + url.search + url.hash;
  } catch {
    return href;
  }
}

const PREF_PREFIX = "cm_pref_v2";
const RECENT_PREFIX = "cm_recent_v2";

function safeStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}

export function getScopedLastBranch(userKey: string | undefined, orgId: string | null | undefined): string | null {
  const storage = safeStorage();
  if (!storage || !userKey || !orgId) return null;
  return storage.getItem(`${PREF_PREFIX}:${userKey}:${orgId}:last_branch`) || null;
}

export function setScopedLastBranch(userKey: string | undefined, orgId: string | null | undefined, branchId: string | null): void {
  const storage = safeStorage();
  if (!storage || !userKey || !orgId || !branchId) return;
  storage.setItem(`${PREF_PREFIX}:${userKey}:${orgId}:last_branch`, branchId);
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

export function getRecentWorkspaceItems(
  userKey: string | undefined,
  orgId?: string | null,
  validAssignments?: Assignment[],
): RecentWorkspaceItem[] {
  const storage = safeStorage();
  if (!storage || !userKey) return [];
  try {
    const parsed = JSON.parse(storage.getItem(`${RECENT_PREFIX}:${userKey}`) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const validKeys = validAssignments ? new Set(deduplicateAssignments(validAssignments).map(assignmentKey)) : null;
    const allValid = parsed.filter((item): item is RecentWorkspaceItem =>
      Boolean(
        item && typeof item === "object"
        && typeof item.taskId === "string"
        && typeof item.href === "string"
        && (!validKeys || (typeof item.assignmentKey === "string" && validKeys.has(item.assignmentKey))),
      ),
    );
    if (validKeys && allValid.length !== parsed.length) {
      storage.setItem(`${RECENT_PREFIX}:${userKey}`, JSON.stringify(allValid));
    }
    return allValid.filter((item) => !orgId || item.orgId === orgId);
  } catch {
    return [];
  }
}

export function recordRecentWorkspaceItem(userKey: string | undefined, item: RecentWorkspaceItem): void {
  const storage = safeStorage();
  if (!storage || !userKey) return;
  try {
    const cleanItem: RecentWorkspaceItem = { ...item, href: sanitizeRecentHref(item.href) };
    const existing = getRecentWorkspaceItems(userKey);
    const filtered = existing.filter(
      (entry) => !(entry.taskId === cleanItem.taskId && entry.assignmentKey === cleanItem.assignmentKey),
    );
    storage.setItem(`${RECENT_PREFIX}:${userKey}`, JSON.stringify([cleanItem, ...filtered].slice(0, 8)));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearUserContextStorage(userKey?: string): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (!key) continue;
      if (key.startsWith("cm_context_") || (userKey && (key.startsWith(`${PREF_PREFIX}:${userKey}:`) || key.startsWith(`${RECENT_PREFIX}:${userKey}`)))) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors.
  }
}

export const clearLegacyContextStorage = clearUserContextStorage;
