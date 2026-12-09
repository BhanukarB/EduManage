import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchStudentsPage } from "@/components/branch/branch-students-page";

export default async function BranchStudentsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const { manager } = await requireActiveDashboardContext(await searchParams);
  if (!manager) redirect("/dashboard");
  return <BranchStudentsPage key={manager.branchId} {...manager} />;
}
