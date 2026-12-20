import type { ReactElement } from "react";
import { notFound, redirect } from "next/navigation";
import { BatchDetailsPage, SectionDetailsPage } from "@/components/pages/section-details-page";
import { requireActiveDashboardContext } from "@/lib/auth-server";

interface SectionRouteProps {
  params: Promise<{ classId: string; groupType: string; groupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function SectionRoute({ params, searchParams }: SectionRouteProps): Promise<ReactElement> {
  const { classId, groupType, groupId } = await params;
  if (groupType !== "sections" && groupType !== "batches") notFound();
  const context = await requireActiveDashboardContext(await searchParams, `/classes/${classId}/${groupType}/${groupId}`);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason={`Choose a branch to open ${groupType === "batches" ? "batch" : "section"} details.`} assignments={context.ambiguousCandidates ?? context.assignments} />;
  const { manager } = context;
  if (!manager) redirect("/dashboard");
  if (groupType === "batches") {
    return <BatchDetailsPage key={`${manager.branchId}:${classId}:${groupId}`} {...manager} classId={classId} batchId={groupId} />;
  }
  return <SectionDetailsPage key={`${manager.branchId}:${classId}:${groupId}`} {...manager} classId={classId} sectionId={groupId} />;
}
