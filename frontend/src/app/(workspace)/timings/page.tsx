import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { requireActiveDashboardContext } from "@/lib/auth-server";
import { BranchTimingsPage } from "@/components/branch/branch-timings-page";

export default async function BranchTimingsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const { manager } = await requireActiveDashboardContext(await searchParams);
  if (!manager) redirect("/dashboard");
  return <BranchTimingsPage key={manager.branchId} {...manager} />;
}
