import { redirect } from "next/navigation";
import type { ReactElement } from "react";
import { OrgPageSetup } from "@/components/org-admin/org-page-setup";
import { requireActiveDashboardContext } from "@/lib/auth-server";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const { organisationId, manager, superUser } = await requireActiveDashboardContext(await searchParams);
  if (!organisationId || manager || superUser) redirect("/dashboard");
  return <OrgPageSetup key={organisationId} orgId={organisationId} />;
}
