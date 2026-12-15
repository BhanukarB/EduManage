import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchDetailsPage } from "@/components/branch/branch-details-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchStaffRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await requireActiveDashboardContext(await searchParams, "/staff");
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch to open branch staff." assignments={context.ambiguousCandidates ?? context.assignments} />;
  if (!context.manager) redirect("/dashboard");
  return <BranchDetailsPage key={context.manager.branchId} {...context.manager} branchManager initialStaffView />;
}
