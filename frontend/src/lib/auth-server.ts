import "server-only";
import { NextResponse } from "next/server";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Assignment } from "@/types/domain";
import { deduplicateAssignments, isMultiRoleAssignments, resolveRouteContext } from "./workspace-context";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  backendUrl,
  clearTokenCookies,
  decodeTokenClaims,
  isExpired,
  isNearExpiry,
  refreshTokens,
  setTokenCookies,
  type JwtClaims,
  type TokenPair,
} from "./auth-tokens";

export {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  backendUrl,
  clearTokenCookies,
  decodeTokenClaims,
  isExpired,
  isNearExpiry,
  refreshTokens,
  setTokenCookies,
  type JwtClaims,
  type TokenPair,
};

export function getRoleNames(claims: JwtClaims | null): string[] {
  if (!claims) return [];
  return [claims.roles, claims.role_names]
    .flatMap((roles) => Array.isArray(roles) ? roles : [])
    .filter((role): role is string => typeof role === "string");
}

interface BranchManagerContext {
  orgId: string;
  branchId: string;
}

export interface DashboardContext {
  email?: string;
  userKey?: string;
  superUser: boolean;
  organisationId: string | null;
  manager: BranchManagerContext | null;
  teacher?: (BranchManagerContext & { branchName: string | null }) | null;
  student?: (BranchManagerContext & { branchName: string | null }) | null;
  activeRoleId?: string | null;
  activeOrgId?: string | null;
  activeBranchId?: string | null;
  activeRoleName?: string | null;
  pendingBranch?: boolean;
  ambiguousCandidates?: Assignment[];
  isMultiRole?: boolean;
  assignments?: Assignment[];
  invalidContext?: { roleId?: string; orgId?: string; branchId?: string; reason: string } | null;
  workspaceView?: string | null;
}

export const getServerAssignments = cache(async (token?: string): Promise<Assignment[] | null> => {
  if (!token) return null;
  let response: Response;
  try {
    response = await fetch(backendUrl("users/me/assignments"), {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  } catch {
    return null;
  }
  if (response.status === 401) redirect("/login");
  if (!response.ok) return null;
  return response.json() as Promise<Assignment[]>;
});

function emptyContext(
  base: Pick<DashboardContext, "email" | "userKey" | "isMultiRole" | "assignments" | "workspaceView">,
  overrides?: Partial<DashboardContext>,
): DashboardContext {
  return {
    ...base,
    superUser: false,
    organisationId: null,
    manager: null,
    teacher: null,
    student: null,
    activeRoleId: null,
    activeOrgId: null,
    activeBranchId: null,
    activeRoleName: null,
    ...overrides,
  };
}

export async function requireActiveDashboardContext(
  params?: Record<string, string | string[] | undefined>,
  pathname = "/dashboard",
): Promise<DashboardContext> {
  const jar = await requireAuth();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token || isExpired(token)) redirect("/login");
  const claims = decodeTokenClaims(token);
  const email = typeof claims?.email === "string" ? claims.email : undefined;
  const userKey = typeof claims?.sub === "string"
    ? claims.sub
    : typeof claims?.userId === "string"
      ? claims.userId
      : email;
  const rawAssignments = await getServerAssignments(token);
  if (!rawAssignments) return requireDashboardContext();
  const assignments = deduplicateAssignments(rawAssignments);

  const roleId = typeof params?.role === "string" ? params.role : undefined;
  const orgId = typeof params?.org === "string" ? params.org : undefined;
  const branchId = typeof params?.branch === "string" ? params.branch : undefined;
  const workspaceView = typeof params?.workspace === "string" ? params.workspace : null;
  const isMultiRole = isMultiRoleAssignments(assignments);
  const base = { email, userKey, isMultiRole, assignments, workspaceView };

  const urlParams = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (typeof v === "string") urlParams.set(k, v);
    }
  }

  const routeRes = resolveRouteContext({
    assignments,
    pathname,
    searchParams: urlParams,
    requested: { roleId, orgId, branchId },
  });

  if (routeRes.status === "invalid") {
    return emptyContext(base, { invalidContext: { roleId, orgId, branchId, reason: routeRes.reason } });
  }
  if (routeRes.status === "ambiguous") {
    const distinctOrgs = new Set(routeRes.candidates.map((item) => item.orgId).filter(Boolean));
    return emptyContext(base, {
      activeRoleId: roleId ?? null,
      activeOrgId: distinctOrgs.size === 1 ? (routeRes.candidates[0]?.orgId ?? null) : null,
      activeRoleName: routeRes.candidates[0]?.name ?? null,
      pendingBranch: true,
      ambiguousCandidates: routeRes.candidates,
    });
  }

  let selected: Assignment | undefined;
  if (routeRes.status === "resolved") {
    selected = routeRes.assignment;
  } else {
    const distinctOrgs = new Set(assignments.map((item) => item.orgId).filter(Boolean));
    const preferred = assignments.find(item => item.name === "super_admin")
      ?? assignments.find(item => item.name === "org_admin")
      ?? assignments.find(item => item.name === "branch_manager")
      ?? assignments.find(item => item.name === "teacher")
      ?? assignments[0];
    const sameRoleMatches = preferred ? assignments.filter((item) => item.roleId === preferred.roleId) : [];
    if (((!isMultiRole && sameRoleMatches.length > 1) || distinctOrgs.size > 1) && preferred) {
      return emptyContext(base, {
        activeRoleId: isMultiRole ? null : preferred.roleId,
        activeOrgId: distinctOrgs.size === 1 ? (preferred.orgId ?? null) : null,
        activeRoleName: isMultiRole ? null : preferred.name,
        pendingBranch: true,
        ambiguousCandidates: isMultiRole ? assignments : sameRoleMatches,
      });
    }
    selected = preferred;
  }

  if (!selected) return emptyContext(base);

  const branch = selected.orgId && selected.branchId ? { orgId: selected.orgId, branchId: selected.branchId } : null;
  return {
    email,
    userKey,
    superUser: selected.name === "super_admin",
    organisationId: selected.name === "org_admin" ? selected.orgId : null,
    manager: selected.name === "branch_manager" ? branch : null,
    teacher: selected.name === "teacher" && branch ? { ...branch, branchName: selected.branchName } : null,
    student: selected.name === "student" && branch ? { ...branch, branchName: selected.branchName } : null,
    activeRoleId: selected.roleId,
    activeOrgId: selected.orgId,
    activeBranchId: selected.branchId,
    activeRoleName: selected.name,
    isMultiRole,
    assignments,
    workspaceView,
  };
}

export async function requireDashboardContext(): Promise<DashboardContext> {
  const jar = await requireAuth();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token || isExpired(token)) redirect("/login");
  const claims = decodeTokenClaims(token);
  if (!claims) redirect("/login");
  const roles = getRoleNames(claims);
  const orgId = typeof claims.orgId === "string" ? claims.orgId : null;
  return {
    email: typeof claims.email === "string" ? claims.email : undefined,
    superUser: roles.includes("super_user") || roles.includes("super_admin"),
    organisationId: roles.includes("org_admin") ? orgId : null,
    manager: roles.includes("branch_manager") && orgId && typeof claims.branchId === "string"
      ? { orgId, branchId: claims.branchId }
      : null,
  };
}

export async function requireAuth(): Promise<Awaited<ReturnType<typeof cookies>>> {
  const jar = await cookies();
  if (!jar.has(ACCESS_COOKIE) && !jar.has(REFRESH_COOKIE)) redirect("/login");
  return jar;
}

export function hasSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function proxyAuthJsonPost<TBody, TUpstream = Record<string, unknown>>(
  request: Request,
  options: {
    endpoint: string;
    unavailable5xx: string;
    unavailableNetwork: string;
    fallbackError: string;
    validate: (body: Record<string, unknown>) => { ok: true; payload: TBody } | { ok: false; message: string };
    onSuccess: (data: TUpstream | null) => NextResponse | Promise<NextResponse>;
    onErrorStatus?: (status: number, data: TUpstream | null) => string | null;
  },
): Promise<NextResponse> {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const checked = options.validate(rawBody);
  if (!checked.ok) {
    return NextResponse.json({ message: checked.message }, { status: 400 });
  }

  try {
    const upstream = await fetch(backendUrl(options.endpoint), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(checked.payload),
      cache: "no-store",
    });
    const data = (await upstream.json().catch(() => null)) as (TUpstream & { message?: unknown }) | null;

    if (!upstream.ok) {
      const custom = options.onErrorStatus?.(upstream.status, data);
      const message =
        custom ??
        (typeof data?.message === "string"
          ? data.message
          : upstream.status >= 500
            ? options.unavailable5xx
            : options.fallbackError);
      return NextResponse.json({ message }, { status: upstream.status });
    }

    return options.onSuccess(data);
  } catch {
    return NextResponse.json({ message: options.unavailableNetwork }, { status: 502 });
  }
}
