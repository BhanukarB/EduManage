import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchTimingsPage } from "@/components/branch/branch-timings-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchTimingsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const context = await requireActiveDashboardContext(await searchParams, "/timings");
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch to open class timings." assignments={context.ambiguousCandidates ?? context.assignments} />;
  if (!context.manager) redirect("/dashboard");
  return <BranchTimingsPage key={context.manager.branchId} {...context.manager} />;
}
