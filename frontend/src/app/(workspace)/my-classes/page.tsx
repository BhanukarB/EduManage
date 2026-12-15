import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { StudentClassesPage } from "@/components/student/student-classes-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function StudentClassesRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireActiveDashboardContext(await searchParams, "/my-classes");
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (context.pendingBranch) return <InvalidContextRecovery pendingSelection reason="Choose a branch to open your classes." assignments={context.ambiguousCandidates ?? context.assignments} />;
  if (!context.student) redirect("/dashboard");
  return (
    <StudentClassesPage
      key={`${context.student.orgId}:${context.student.branchId}`}
      orgId={context.student.orgId}
      branchId={context.student.branchId}
      branchName={context.student.branchName}
    />
  );
}
