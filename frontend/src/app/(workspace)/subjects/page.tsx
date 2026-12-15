import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { BranchSubjectsPage } from "@/components/branch/branch-subjects-page";
import { SubjectsPage } from "@/components/org-admin/subjects-page";
import { requireActiveDashboardContext } from "@/lib/auth-server";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<ReactElement> {
  const context = await requireActiveDashboardContext(await searchParams, "/subjects");
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a workspace to open subjects." assignments={context.ambiguousCandidates ?? context.assignments} />;
  const { organisationId, manager, superUser } = context;
  if (manager && !superUser) return <BranchSubjectsPage key={manager.branchId} {...manager} />;
  if (!organisationId || superUser) redirect("/dashboard");
  return <SubjectsPage key={organisationId} orgId={organisationId} />;
}
