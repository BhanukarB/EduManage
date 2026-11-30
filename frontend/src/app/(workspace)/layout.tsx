import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactElement, ReactNode } from "react";
import { WorkspaceShell } from "@/components/layout/workspace-sidebar";
import { ACCESS_COOKIE, getServerAssignments, requireDashboardContext } from "@/lib/auth-server";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function WorkspaceLayout({ children }: { children: ReactNode }): Promise<ReactElement> {
  const [{ email, superUser, manager, organisationId }, jar] = await Promise.all([
    requireDashboardContext(),
    cookies(),
  ]);
  const assignments = (await getServerAssignments(jar.get(ACCESS_COOKIE)?.value)) ?? [];
  const role = superUser ? "super" : manager ? "branch" : organisationId ? "organisation" : "member";
  const hidden = jar.get("cm_sidebar_hidden")?.value === "1";

  return <WorkspaceShell role={role} email={email} initiallyHidden={hidden} assignments={assignments}>{children}</WorkspaceShell>;
}
