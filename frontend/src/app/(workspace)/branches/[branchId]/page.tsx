import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchDetailsPage } from "@/components/branch/branch-details-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchPage({ params, searchParams }: { params: Promise<{ branchId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ branchId }, query] = await Promise.all([params, searchParams]);
  const context = await requireActiveDashboardContext(query, `/branches/${branchId}`);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a workspace to open this branch." assignments={context.ambiguousCandidates ?? context.assignments} />;
  const { manager, organisationId } = context;
  if (manager) {
    if (manager.branchId !== branchId) redirect("/dashboard");
    if (query.view === "staff") redirect("/staff");
    return <BranchDetailsPage {...manager} branchManager />;
  }
  if (!organisationId) redirect("/dashboard");
  return <BranchDetailsPage key={branchId} orgId={organisationId} branchId={branchId} />;
}
