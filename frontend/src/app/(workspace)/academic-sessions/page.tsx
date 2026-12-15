import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { AcademicSessionsPage } from "@/components/org-admin/academic-sessions-page";
import { requireActiveDashboardContext } from "@/lib/auth-server";

import { InvalidContextRecovery } from "@/components/dashboard/invalid-context-recovery";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const context = await requireActiveDashboardContext(await searchParams);
  if (context.invalidContext) return <InvalidContextRecovery reason={context.invalidContext.reason} assignments={context.assignments} />;
  const { organisationId, manager, superUser } = context;
  if (!organisationId || manager || superUser) redirect("/dashboard");
  return <AcademicSessionsPage key={organisationId} orgId={organisationId} />;
}
