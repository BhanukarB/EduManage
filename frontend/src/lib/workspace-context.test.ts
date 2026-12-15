import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Assignment } from "../types/domain";
import {
  WORKSPACE_TASKS,
  assignmentKey,
  buildTaskHref,
  isMultiRoleAssignments,
  resolveTaskAssignment,
  validateExplicitContext,
} from "./workspace-context";
import { resolveNotificationNavigation } from "./notification-link";

const ORG_A = "org-a";
const ORG_B = "org-b";
const BRANCH_NORTH = "branch-north";
const BRANCH_SOUTH = "branch-south";
const BRANCH_WEST = "branch-west";

const ROLE_ORG_ADMIN = "role-org-admin";
const ROLE_BRANCH_MANAGER = "role-branch-manager";
const ROLE_TEACHER = "role-teacher";
const ROLE_SUPER_ADMIN = "role-super-admin";

const multiRoleSameBranch: Assignment[] = [
  { roleId: ROLE_ORG_ADMIN, name: "org_admin", roleType: 1, orgId: ORG_A, branchId: null, branchName: null },
  { roleId: ROLE_BRANCH_MANAGER, name: "branch_manager", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North Branch" },
  { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North Branch" },
];

describe("workspace-context", () => {
  it("preserves single-role detection even across multiple branches", () => {
    const singleRoleMultiBranch: Assignment[] = [
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" },
      { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_SOUTH, branchName: "South" },
    ];
    assert.equal(isMultiRoleAssignments(singleRoleMultiBranch), false);
    assert.equal(isMultiRoleAssignments([
      { roleId: ROLE_SUPER_ADMIN, name: "super_admin", roleType: 0, orgId: null, branchId: null, branchName: null },
    ]), false);
    assert.equal(isMultiRoleAssignments(multiRoleSameBranch), true);
  });

  it("identifies assignments by complete role, org, and branch tuple", () => {
    const a1: Assignment = { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_A, branchId: BRANCH_NORTH, branchName: "North" };
    const a2: Assignment = { roleId: ROLE_TEACHER, name: "teacher", roleType: 2, orgId: ORG_B, branchId: BRANCH_WEST, branchName: "West" };
    assert.notEqual(assignmentKey(a1), assignmentKey(a2));
  });

  it("resolves cross-role tasks without manual role switching when unambiguous", () => {
    // Org Admin selects Take Attendance -> resolves to Teacher in same org
    const attendance = resolveTaskAssignment({
      assignments: multiRoleSameBranch,
      requiredRole: WORKSPACE_TASKS["teaching:attendance"].requiredRole,
      current: { roleId: ROLE_ORG_ADMIN, orgId: ORG_A, branchId: null },
    });
    assert.equal(attendance.status, "resolved");
    if (attendance.status === "resolved") {
      assert.equal(attendance.assignment.name, "teacher");
      assert.equal(attendance.assignment.branchId, BRANCH_NORTH);
      const href = buildTaskHref(WORKSPACE_TASKS["teaching:attendance"], attendance.assignment);
      assert.match(href, /^\/classes\?/);
      assert.match(href, /task=attendance/);
      assert.match(href, new RegExp(`role=${ROLE_TEACHER}`));
    }

    // Teacher selects Students -> retains current branch for Branch Manager
    const students = resolveTaskAssignment({
      assignments: multiRoleSameBranch,
      requiredRole: WORKSPACE_TASKS["branch:students"].requiredRole,
      current: { roleId: ROLE_TEACHER, orgId: ORG_A, branchId: BRANCH_NORTH },
    });
    assert.equal(students.status, "resolved");
    if (students.status === "resolved") {
      assert.equal(students.assignment.name, "branch_manager");
      assert.equal(students.assignment.branchId, BRANCH_NORTH);
    }

    // Branch Manager selects My Website -> resolves to Org Admin in same org
    const website = resolveTaskAssignment({
      assignments: multiRoleSameBranch,
      requiredRole: WORKSPACE_TASKS["institute:website"].requiredRole,
      current: { roleId: ROLE_BRANCH_MANAGER, orgId: ORG_A, branchId: BRANCH_NORTH },
    });
    assert.equal(website.status, "resolved");
    if (website.status === "resolved") {
      assert.equal(website.assignment.name, "org_admin");
      assert.equal(website.assignment.branchId, null);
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

    const invalidOrg = validateExplicitContext(multiRoleSameBranch, {
      roleId: ROLE_ORG_ADMIN,
      orgId: ORG_B,
    });
    assert.equal(invalidOrg.status, "invalid");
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
