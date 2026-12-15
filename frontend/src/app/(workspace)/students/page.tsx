import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchStudentsPage } from "@/components/branch/branch-students-page";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function BranchStudentsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const context = await requireActiveDashboardContext(await searchParams);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  if (!context.manager) redirect("/dashboard");
  return <BranchStudentsPage key={context.manager.branchId} {...context.manager} />;
}
