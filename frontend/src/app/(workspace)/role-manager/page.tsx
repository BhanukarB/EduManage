import type { ReactElement } from "react";
import DashboardPage from "@/components/dashboard/dashboard-page";
import { requireActiveDashboardContext } from "@/lib/auth-server";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<ReactElement> {
  return <DashboardPage section="Role Manager" context={await requireActiveDashboardContext(await searchParams, "/role-manager")} />;
}
