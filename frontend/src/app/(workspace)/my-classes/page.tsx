import { redirect } from "next/navigation";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { StudentClassesPage } from "@/components/student/student-classes-page";

export default async function StudentClassesRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireActiveDashboardContext(await searchParams);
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
