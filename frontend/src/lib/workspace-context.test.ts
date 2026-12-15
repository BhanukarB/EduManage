import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Assignment } from "../types/domain";
import {
  WORKSPACE_TASKS,
  assignmentKey,
  buildTaskHref,
  clearUserContextStorage,
  deduplicateAssignments,
  getRecentWorkspaceItems,
  getScopedLastBranch,
  inferRouteRoles,
  isMultiRoleAssignments,
  recordRecentWorkspaceItem,
  resolveRouteContext,
  resolveTaskAssignment,
  sanitizeRecentHref,
  setScopedLastBranch,
  validateExplicitContext,
} from "./workspace-context";
import { resolveNotificationNavigation } from "./notification-link";
import { scopedReadKey } from "./api";

const ORG_A = "org-a";
const ORG_B = "org-b";
const BRANCH_NORTH = "branch-north";
const BRANCH_SOUTH = "branch-south";
const BRANCH_WEST = "branch-west";

const ROLE_ORG_ADMIN = "role-org-admin";
const ROLE_BRANCH_MANAGER = "role-branch-manager";
const ROLE_TEACHER = "role-teacher";
const ROLE_STUDENT = "role-student";
const ROLE_SUPER_ADMIN = "role-super-admin";

const multiRoleSameBranch: Assignment[] = [
  { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
  { roleId: ROLE_BRANCH_MANAGER, name: "branch_manager", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North Branch" },
  { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North Branch" },
];

describe("workspace-context", () => {
  it("deduplicates identical assignment tuples", () => {
    const dupes: Assignment[] = [
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    assert.equal(deduplicateAssignments(dupes).length, 2);
  });

  it("preserves single-role detection and supports all multi-role combinations", () => {
    const singleRoleMultiBranch: Assignment[] = [
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    assert.equal(isMultiRoleAssignments(singleRoleMultiBranch), false);
    assert.equal(isMultiRoleAssignments([
      { roleId: ROLE_SUPER_ADMIN, name: "super_admin", roleType: 0, orgId: null, branchId: null, branchName: null },
    ]), false);
    assert.equal(isMultiRoleAssignments(multiRoleSameBranch), true);

    // Teacher + Student
    assert.equal(isMultiRoleAssignments([
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_STUDENT, name: "student", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ]), true);

    // Super Admin + additional role
    assert.equal(isMultiRoleAssignments([
      { roleId: ROLE_SUPER_ADMIN, name: "super_admin", roleType: 0, orgId: null, branchId: null, branchName: null },
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
    ]), true);
  });

  it("requires explicit selection for same role in multiple organisations or branches", () => {
    const multiOrgAdmin: Assignment[] = [
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_B, branchId: null, branchName: null },
    ];
    const orgAmbiguous = validateExplicitContext(multiOrgAdmin, { roleId: ROLE_ORG_ADMIN });
    assert.equal(orgAmbiguous.status, "ambiguous");

    const multiBranchTeacher: Assignment[] = [
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    const branchAmbiguous = validateExplicitContext(multiBranchTeacher, { roleId: ROLE_TEACHER, orgId: ORG_A });
    assert.equal(branchAmbiguous.status, "ambiguous");
  });

  it("infers route roles for task URLs without context and preserves filters", () => {
    const roles = inferRouteRoles("/classes", new URLSearchParams("task=attendance&date=2026-12-15"));
    assert.deepEqual(roles, ["teacher"]);
    assert.deepEqual(inferRouteRoles("/students", new URLSearchParams("action=add")), ["branch_manager"]);
    assert.deepEqual(inferRouteRoles("/my-classes", new URLSearchParams()), ["student"]);

    // Deep link without context resolves unambiguously for single-branch teacher
    const resolved = resolveRouteContext({
      assignments: multiRoleSameBranch,
      pathname: "/classes",
      searchParams: new URLSearchParams("task=attendance&date=2026-12-15"),
      requested: {},
    });
    assert.equal(resolved.status, "resolved");
    if (resolved.status === "resolved") {
      assert.equal(resolved.assignment.name, "teacher");
    }

    // Deep link with partial context (?role=TEACHER) completes org & branch when unique
    const partial = resolveRouteContext({
      assignments: multiRoleSameBranch,
      pathname: "/classes",
      searchParams: new URLSearchParams("task=attendance"),
      requested: { roleId: ROLE_TEACHER },
    });
    assert.equal(partial.status, "resolved");
    if (partial.status === "resolved") {
      assert.equal(partial.assignment.orgId, ORG_A);
      assert.equal(partial.assignment.branchId, BRANCH_NORTH);
    }

    // Deep link with incompatible explicit role (/org-page?role=TEACHER) is rejected
    const incompatible = resolveRouteContext({
      assignments: multiRoleSameBranch,
      pathname: "/org-page",
      searchParams: new URLSearchParams(),
      requested: { roleId: ROLE_TEACHER },
    });
    assert.equal(incompatible.status, "invalid");
  });

  it("retains last working branch across Branch Manager -> Org Admin -> Teacher", () => {
    const twoBranchAllRoles: Assignment[] = [
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
      { roleId: ROLE_BRANCH_MANAGER, name: "branch_manager", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];

    // Currently Org Admin (branchId: null), last working branch in Org A was North
    const res = resolveTaskAssignment({
      assignments: twoBranchAllRoles,
      requiredRole: "teacher",
      current: { roleId: ROLE_ORG_ADMIN, orgId: ORG_A, branchId: null },
      remembered: { lastBranchId: BRANCH_NORTH },
    });
    assert.equal(res.status, "resolved");
    if (res.status === "resolved") {
      assert.equal(res.assignment.branchId, BRANCH_NORTH);
    }

    // Never attach remembered branch to Org Admin
    const orgRes = resolveTaskAssignment({
      assignments: twoBranchAllRoles,
      requiredRole: "org_admin",
      current: { roleId: ROLE_TEACHER, orgId: ORG_A, branchId: BRANCH_NORTH },
      remembered: { lastBranchId: BRANCH_NORTH },
    });
    assert.equal(orgRes.status, "resolved");
    if (orgRes.status === "resolved") {
      assert.equal(orgRes.assignment.branchId, null);
    }
  });

  it("resolves cross-role tasks without manual role switching when unambiguous", () => {
    const students = resolveTaskAssignment({
      assignments: multiRoleSameBranch,
      requiredRole: WORKSPACE_TASKS["branch:students"].requiredRole,
      current: { roleId: ROLE_TEACHER, orgId: ORG_A, branchId: BRANCH_NORTH },
    });
    assert.equal(students.status, "resolved");
    if (students.status === "resolved") {
      assert.equal(students.assignment.name, "branch_manager");
      assert.equal(students.assignment.branchId, BRANCH_NORTH);
      const href = buildTaskHref(WORKSPACE_TASKS["branch:add-student"], students.assignment);
      assert.match(href, /^\/students\?/);
      assert.match(href, /action=add/);
    }
  });

  it("asks user to choose when target role is unavailable at current branch", () => {
    const splitBranchAssignments: Assignment[] = [
      { roleId: ROLE_BRANCH_MANAGER, name: "branch_manager", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    const res = resolveTaskAssignment({
      assignments: splitBranchAssignments,
      requiredRole: "teacher",
      current: { roleId: ROLE_BRANCH_MANAGER, orgId: ORG_A, branchId: BRANCH_NORTH },
    });
    assert.equal(res.status, "ambiguous");
    if (res.status === "ambiguous") {
      assert.equal(res.reason, "branch-unavailable");
      assert.equal(res.candidates.length, 1);
      assert.equal(res.candidates[0].branchId, BRANCH_SOUTH);
    }
  });

  it("never silently switches to another organisation", () => {
    const multiOrgAssignments: Assignment[] = [
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_B, branchId: BRANCH_WEST, branchName: "West" },
    ];
    const res = resolveTaskAssignment({
      assignments: multiOrgAssignments,
      requiredRole: "teacher",
      current: { roleId: ROLE_ORG_ADMIN, orgId: ORG_A, branchId: null },
    });
    assert.equal(res.status, "ambiguous");
    if (res.status === "ambiguous") {
      assert.equal(res.reason, "cross-org");
    }
  });

  it("rejects invalid or revoked explicit context without silent fallback", () => {
    const invalid = validateExplicitContext(multiRoleSameBranch, {
      roleId: ROLE_TEACHER,
      orgId: ORG_A,
      branchId: "revoked-branch",
    });
    assert.equal(invalid.status, "invalid");
  });

  it("sanitizes transient action params from recent activity URLs", () => {
    assert.equal(
      sanitizeRecentHref("/students?role=r1&org=o1&branch=b1&action=add"),
      "/students?role=r1&org=o1&branch=b1",
    );
    assert.equal(
      sanitizeRecentHref("/classes?role=r1&org=o1&branch=b1&task=attendance"),
      "/classes?role=r1&org=o1&branch=b1&task=attendance",
    );
  });

  it("prunes revoked recent activities and isolates user preferences", () => {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        get length() { return store.size; },
        key(i: number) { return [...store.keys()][i] ?? null; },
        getItem(k: string) { return store.get(k) ?? null; },
        setItem(k: string, v: string) { store.set(k, v); },
        removeItem(k: string) { store.delete(k); },
      },
    };

    try {
      setScopedLastBranch("user-1", ORG_A, BRANCH_NORTH);
      assert.equal(getScopedLastBranch("user-1", ORG_A), BRANCH_NORTH);
      assert.equal(getScopedLastBranch("user-2", ORG_A), null);

      const validAssignment = multiRoleSameBranch[2];
      recordRecentWorkspaceItem("user-1", {
        taskId: "teaching:attendance",
        label: "Take Attendance",
        group: "teaching",
        href: "/classes?role=role-teacher&org=org-a&branch=branch-north&task=attendance",
        assignmentKey: assignmentKey(validAssignment),
        orgId: ORG_A,
        branchId: BRANCH_NORTH,
        branchName: "North Branch",
        visitedAt: 1000,
      });

      assert.equal(getRecentWorkspaceItems("user-1", ORG_A, multiRoleSameBranch).length, 1);
      // Revoke teacher assignment -> recent item is pruned
      assert.equal(getRecentWorkspaceItems("user-1", ORG_A, multiRoleSameBranch.slice(0, 2)).length, 0);

      clearUserContextStorage("user-1");
      assert.equal(getScopedLastBranch("user-1", ORG_A), null);
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});

describe("api context scoping", () => {
  it("scopes cache keys to roleId, orgId, and branchId", () => {
    const k1 = scopedReadKey("organisations/branches/b1/classes", {
      roleId: ROLE_TEACHER,
      orgId: ORG_A,
      branchId: BRANCH_NORTH,
    });
    const k2 = scopedReadKey("organisations/branches/b1/classes", {
      roleId: ROLE_BRANCH_MANAGER,
      orgId: ORG_A,
      branchId: BRANCH_NORTH,
    });
    assert.notEqual(k1, k2);
  });
});

describe("notification-link cross-role resolution", () => {
  it("resolves a teaching notification opened while acting as org_admin", () => {
    const result = resolveNotificationNavigation({
      link: "/classes/c1/sections/s1/students?tab=study-material&subjectId=sub1",
      orgId: ORG_A,
      metadata: { branchId: BRANCH_NORTH },
      assignments: multiRoleSameBranch,
      currentContext: { roleId: ROLE_ORG_ADMIN, orgId: ORG_A, branchId: null },
      origin: "http://localhost:3000",
    });
    assert.equal(result.status, "resolved");
    if (result.status === "resolved") {
      assert.match(result.href, new RegExp(`role=${ROLE_TEACHER}`));
      assert.match(result.href, new RegExp(`branch=${BRANCH_NORTH}`));
      assert.match(result.href, /tab=study-material/);
      assert.match(result.href, /subjectId=sub1/);
    }
  });

  it("asks user to choose when notification branch is ambiguous", () => {
    const twoBranchTeacher: Assignment[] = [
      { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    const result = resolveNotificationNavigation({
      link: "/classes/c1/sections/s1/students?tab=attendance",
      orgId: ORG_A,
      assignments: twoBranchTeacher,
      currentContext: { roleId: ROLE_ORG_ADMIN, orgId: ORG_A, branchId: null },
      origin: "http://localhost:3000",
    });
    assert.equal(result.status, "ambiguous");
    if (result.status === "ambiguous") {
      assert.equal(result.candidates.length, 2);
      const chosenHref = result.buildHref(twoBranchTeacher[2]);
      assert.match(chosenHref, new RegExp(`branch=${BRANCH_SOUTH}`));
    }
  });

  it("rejects notification with incompatible explicit role or metadata role name for destination route", () => {
    const result = resolveNotificationNavigation({
      link: `/org-page?role=${ROLE_TEACHER}`,
      orgId: ORG_A,
      assignments: multiRoleSameBranch,
      origin: "http://localhost:3000",
    });
    assert.equal(result.status, "invalid");

    const byRoleName = resolveNotificationNavigation({
      link: "/org-page",
      orgId: ORG_A,
      metadata: { role: "teacher" },
      assignments: multiRoleSameBranch,
      origin: "http://localhost:3000",
    });
    assert.equal(byRoleName.status, "invalid");
  });

  it("rejects external notification URLs safely", () => {
    const result = resolveNotificationNavigation({
      link: "https://evil.example/phish",
      orgId: ORG_A,
      assignments: multiRoleSameBranch,
      origin: "http://localhost:3000",
    });
    assert.equal(result.status, "resolved");
    if (result.status === "resolved") {
      assert.equal(result.href, "/notifications");
    }
  });
});
