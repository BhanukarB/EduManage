import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchClassesPage } from "@/components/branch/branch-classes-page";
import { TeachingDashboard } from "@/components/teacher/teaching-dashboard";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchClassesRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await requireActiveDashboardContext(await searchParams, "/classes");
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch or role to open classes." assignments={context.ambiguousCandidates ?? context.assignments} />;
  if (context.teacher) return <TeachingDashboard {...context.teacher} />;
  if (!context.manager) redirect("/dashboard");
  return <BranchClassesPage key={context.manager.branchId} {...context.manager} />;
}
