import type { Assignment } from "../types/domain";
import {
  getScopedRememberedBranch,
  resolveTaskAssignment,
  validateExplicitContext,
  type ContextTuple,
} from "./workspace-context";

export type NotificationNavigationResult =
  | { status: "resolved"; href: string }
  | { status: "ambiguous"; candidates: Assignment[]; buildHref: (assignment: Assignment) => string }
  | { status: "invalid"; reason: string };

const TEACHER_TABS = new Set(["attendance", "study-material", "question-material", "assessments", "syllabus"]);

function inferDestinationRoles(pathname: string, params: URLSearchParams): string[] | null {
  if (pathname === "/my-classes") return ["student"];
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
  return null;
}

function applyAssignmentToUrl(target: URL, assignment: Assignment): string {
  target.searchParams.set("role", assignment.roleId);
  if (assignment.orgId) target.searchParams.set("org", assignment.orgId);
  else target.searchParams.delete("org");
  if (assignment.branchId) target.searchParams.set("branch", assignment.branchId);
  else target.searchParams.delete("branch");
  return target.pathname + target.search + target.hash;
}

// Preserve the active workspace context when following a notification for single-role/fallback paths.
export function notificationLink(link: string, query: string): string {
  try {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const target = new URL(link, origin);
    if (target.origin !== origin || !target.pathname.startsWith("/") || target.pathname.startsWith("//")) {
      return "/notifications";
    }
    for (const [name, value] of new URLSearchParams(query)) {
      if (!target.searchParams.has(name)) target.searchParams.set(name, value);
    }
    return target.pathname + target.search + target.hash;
  } catch {
    return "/notifications";
  }
}

export function resolveNotificationNavigation(options: {
  link: string;
  orgId?: string | null;
  metadata?: Record<string, unknown> | null;
  assignments: Assignment[];
  currentContext?: ContextTuple;
  userKey?: string;
  origin?: string;
}): NotificationNavigationResult {
  const { link, orgId, metadata, assignments, currentContext, userKey } = options;
  const origin = options.origin ?? (typeof window !== "undefined" ? window.location.origin : "http://localhost");

  let target: URL;
  try {
    target = new URL(link, origin);
  } catch {
    return { status: "resolved", href: "/notifications" };
  }

  if (target.origin !== origin || !target.pathname.startsWith("/") || target.pathname.startsWith("//")) {
    return { status: "resolved", href: "/notifications" };
  }

  const explicitRoleId = target.searchParams.get("role")
    ?? (typeof metadata?.roleId === "string" ? metadata.roleId : undefined);
  const explicitRoleName = typeof metadata?.role === "string" ? metadata.role : undefined;
  const explicitOrgId = target.searchParams.get("org")
    ?? (typeof metadata?.orgId === "string" ? metadata.orgId : undefined)
    ?? orgId
    ?? undefined;
  const explicitBranchId = target.searchParams.get("branch")
    ?? (typeof metadata?.branchId === "string" ? metadata.branchId : undefined);

  // If the link or metadata carries an explicit roleId, validate it directly.
  if (explicitRoleId) {
    const validation = validateExplicitContext(assignments, {
      roleId: explicitRoleId,
      orgId: explicitOrgId,
      branchId: explicitBranchId,
    });
    if (validation.status === "valid") {
      return { status: "resolved", href: applyAssignmentToUrl(target, validation.assignment) };
    }
    if (validation.status === "ambiguous") {
      return {
        status: "ambiguous",
        candidates: validation.matches,
        buildHref: (assignment) => applyAssignmentToUrl(new URL(target.toString()), assignment),
      };
    }
    return {
      status: "invalid",
      reason: "You do not have an active assignment for this notification's workspace.",
    };
  }

  const candidateRoles = explicitRoleName
    ? [explicitRoleName]
    : inferDestinationRoles(target.pathname, target.searchParams);

  // Neutral routes (e.g. /notifications, /dashboard/profile) keep current valid context if any.
  if (!candidateRoles) {
    if (currentContext?.roleId) {
      const match = assignments.find((item) =>
        item.roleId === currentContext.roleId
        && (!currentContext.orgId || item.orgId === currentContext.orgId)
        && (!currentContext.branchId || item.branchId === currentContext.branchId),
      );
      if (match) return { status: "resolved", href: applyAssignmentToUrl(target, match) };
    }
    return { status: "resolved", href: target.pathname + target.search + target.hash };
  }

  // Try resolving across candidate roles in priority order.
  const allMatchingAssignments: Assignment[] = [];
  const resolvedPerRole: Assignment[] = [];

  for (const roleName of candidateRoles) {
    const matchingRole = assignments.filter((item) => item.name === roleName);
    if (matchingRole.length === 0) continue;

    const rememberedBranch = explicitOrgId && matchingRole[0]
      ? getScopedRememberedBranch(userKey, explicitOrgId, matchingRole[0].roleId)
      : null;

    const resolution = resolveTaskAssignment({
      assignments,
      requiredRole: roleName,
      current: {
        orgId: explicitOrgId ?? currentContext?.orgId,
        branchId: explicitBranchId ?? (
          currentContext?.orgId && (!explicitOrgId || explicitOrgId === currentContext.orgId)
            ? currentContext.branchId
            : null
        ),
      },
      explicit: {
        orgId: explicitOrgId ?? null,
        branchId: explicitBranchId ?? null,
      },
      remembered: { branchId: rememberedBranch },
    });

    if (resolution.status === "resolved") {
      resolvedPerRole.push(resolution.assignment);
      allMatchingAssignments.push(resolution.assignment);
    } else if (resolution.status === "ambiguous") {
      allMatchingAssignments.push(...resolution.candidates);
    }
  }

  if (allMatchingAssignments.length === 0) {
    return {
      status: "invalid",
      reason: "You do not have an active assignment for this notification's workspace.",
    };
  }

  // If multiple roles match (e.g. both teacher and branch_manager for /classes) and no single role was clear,
  // or if a single role has ambiguous branches, ask the user to choose.
  if (resolvedPerRole.length === 1 && allMatchingAssignments.length === 1) {
    return { status: "resolved", href: applyAssignmentToUrl(target, resolvedPerRole[0]) };
  }

  return {
    status: "ambiguous",
    candidates: allMatchingAssignments,
    buildHref: (assignment) => applyAssignmentToUrl(new URL(target.toString()), assignment),
  };
}
