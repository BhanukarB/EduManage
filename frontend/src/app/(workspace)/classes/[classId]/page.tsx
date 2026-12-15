import type { ReactElement } from "react";
import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchClassDetailsPage } from "@/components/branch/branch-class-details-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchClassDetailsRoute({ params, searchParams }: { params: Promise<{ classId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<ReactElement> {
  const { classId } = await params;
  const context = await requireActiveDashboardContext(await searchParams, `/classes/${classId}`);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch to open class details." assignments={context.ambiguousCandidates ?? context.assignments} />;
  const { manager } = context;
  if (!manager) redirect("/dashboard");
  return <BranchClassDetailsPage key={`${manager.branchId}:${classId}`} {...manager} classId={classId} />;
}
