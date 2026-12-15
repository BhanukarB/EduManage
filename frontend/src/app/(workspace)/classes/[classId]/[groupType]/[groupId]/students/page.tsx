import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { StudentListPage } from "@/components/branch/student-list-page";

interface ListRoute {
  params: Promise<{ classId: string; groupType: string; groupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function StudentListRoute({ params, searchParams }: ListRoute): Promise<ReactElement> {
  const { classId, groupType, groupId } = await params;
  const context = await requireActiveDashboardContext(await searchParams, `/classes/${classId}/${groupType}/${groupId}/students`);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch or role to open class students." assignments={context.ambiguousCandidates ?? context.assignments} />;
  const { manager, teacher } = context;
  const branchContext = manager ?? teacher;
  if (!branchContext) redirect("/dashboard");
  if (groupType !== "sections" && groupType !== "batches") notFound();
  return (
    <StudentListPage
      key={groupId}
      orgId={branchContext.orgId}
      branchId={branchContext.branchId}
      classId={classId}
      groupId={groupId}
      groupType={groupType}
      readOnly={Boolean(teacher && !manager)}
    />
  );
}
