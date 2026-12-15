import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { Box, Container, Paper, Stack, Typography } from "@mui/material";
import { requireDashboardContext } from "@/lib/auth-server";
import { SignOutButton } from "@/components/sign-out-button";
import { BrandLogo } from "@/components/layout/brand-logo";
import { SuperUserDashboard } from "@/components/super-user/super-user-dashboard";
import { OrganisationAdminDashboard } from "@/components/org-admin/org-admin-dashboard";
import { BranchDetailsPage } from "@/components/branch/branch-details-page";
import { StudentDashboard } from "@/components/student/student-dashboard";
import { TeachingDashboard } from "@/components/teacher/teaching-dashboard";
import { UnifiedHome } from "@/components/dashboard/unified-home";
import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";
import type { requireActiveDashboardContext } from "@/lib/auth-server";

type ActiveContext = Awaited<ReturnType<typeof requireActiveDashboardContext>>;

export default async function DashboardPage({ section, context }: { section: "Dashboard" | "Branches" | "Members" | "Organisations" | "Role Manager"; context?: ActiveContext }): Promise<ReactElement> {
  const resolved = context ?? await requireDashboardContext();
  const { superUser, manager, organisationId, teacher, student, pendingBranch, isMultiRole, invalidContext, assignments, ambiguousCandidates, workspaceView } = resolved;
  if (invalidContext) {
    return <InvalidContextRecovery reason={invalidContext.reason} assignments={assignments} />;
  }
  if (pendingBranch && (!isMultiRole || workspaceView)) {
    return (
      <InvalidContextRecovery
        pendingSelection
        reason="Choose a branch or institute to continue."
        assignments={ambiguousCandidates ?? assignments}
      />
    );
  }
  if (section === "Role Manager" || section === "Organisations") {
    if (!superUser) redirect("/dashboard");
    return <SuperUserDashboard activeSection={section} />;
  }
  if (section !== "Dashboard" && (superUser || manager || !organisationId)) redirect("/dashboard");
  if (superUser) return <SuperUserDashboard activeSection="Organisations" />;
  if (section === "Dashboard" && isMultiRole && workspaceView !== "teaching" && workspaceView !== "branch" && workspaceView !== "institute" && workspaceView !== "learning" && workspaceView !== "platform") {
    return <UnifiedHome />;
  }
  if (manager) return <BranchDetailsPage key={`${manager.orgId}:${manager.branchId}`} {...manager} branchManager />;
  if (teacher) return <TeachingDashboard key={`${teacher.orgId}:${teacher.branchId}`} {...teacher} mode="home" />;
  if (student) return <StudentDashboard key={`${student.orgId}:${student.branchId}`} orgId={student.orgId} branchId={student.branchId} branchName={student.branchName} />;
  if (organisationId) return <OrganisationAdminDashboard key={organisationId} orgId={organisationId} section={section} />;

  return (
    <Box component="main" sx={{ minHeight: "100vh", py: 8 }}>
      <Container maxWidth="md">
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 4 }}>
          <BrandLogo size="sm" />
          <SignOutButton />
        </Stack>
        <Paper elevation={0} sx={{ p: { xs: 4, md: 6 }, border: "1px solid", borderColor: "divider" }}>
          <Typography variant="h4" component="h1" fontWeight={700}>
            You’re signed in
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 1 }}>
            {pendingBranch ? "Choose a branch from the sidebar to continue." : "Your EdBook workspace is ready."}
          </Typography>
        </Paper>
      </Container>
    </Box>
  );
}
