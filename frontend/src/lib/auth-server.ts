import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Assignment } from "@/types/domain";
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

interface DashboardContext {
  email?: string;
  superUser: boolean;
  organisationId: string | null;
  manager: BranchManagerContext | null;
  teacher?: (BranchManagerContext & { branchName: string | null }) | null;
  student?: (BranchManagerContext & { branchName: string | null }) | null;
  activeRoleId?: string | null;
  pendingBranch?: boolean;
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

export async function requireActiveDashboardContext(params?: Record<string, string | string[] | undefined>): Promise<DashboardContext> {
  const jar = await requireAuth();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token || isExpired(token)) redirect("/login");
  const assignments = await getServerAssignments(token);
  if (!assignments) return requireDashboardContext();
  const roleId = typeof params?.role === "string" ? params.role : undefined;
  const branchId = typeof params?.branch === "string" ? params.branch : undefined;
  const roleMatches = assignments.filter(item => !roleId || item.roleId === roleId);
  if (roleId && !branchId && roleMatches.length > 1 && roleMatches.every(item => item.branchId)) {
    return {
      email: typeof decodeTokenClaims(token)?.email === "string" ? decodeTokenClaims(token)?.email as string : undefined,
      superUser: false, organisationId: null, manager: null, teacher: null, activeRoleId: roleId, pendingBranch: true,
    };
  }
  if (roleId && branchId && roleMatches.length > 0 && roleMatches.every(item => item.branchId) &&
      !roleMatches.some(item => item.branchId === branchId)) {
    return { superUser: false, organisationId: null, manager: null, teacher: null, activeRoleId: null };
  }
  const selected = roleMatches.find(item => !item.branchId || item.branchId === branchId)
    ?? roleMatches.find(item => item.branchId)
    ?? assignments.find(item => item.name === "super_admin")
    ?? assignments.find(item => item.name === "org_admin")
    ?? assignments.find(item => item.name === "branch_manager")
    ?? assignments[0];
  if (!selected) return { superUser: false, organisationId: null, manager: null, teacher: null, activeRoleId: null };
  const branch = selected.orgId && selected.branchId ? { orgId: selected.orgId, branchId: selected.branchId } : null;
  return {
    email: typeof decodeTokenClaims(token)?.email === "string" ? decodeTokenClaims(token)?.email as string : undefined,
    superUser: selected.name === "super_admin",
    organisationId: selected.name === "org_admin" ? selected.orgId : null,
    manager: selected.name === "branch_manager" ? branch : null,
    teacher: selected.name === "teacher" && branch ? { ...branch, branchName: selected.branchName } : null,
    student: selected.name === "student" && branch ? { ...branch, branchName: selected.branchName } : null,
    activeRoleId: selected.roleId,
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

export async function requireBranchManager(branchId?: string): Promise<BranchManagerContext> {
  const { manager } = await requireDashboardContext();
  if (!manager || (branchId && manager.branchId !== branchId)) redirect("/dashboard");
  return manager;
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
