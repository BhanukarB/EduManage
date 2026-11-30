import { cookies } from "next/headers";
import type { ReactElement } from "react";
import { LandingPage } from "@/components/pages/landing-page";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "@/lib/auth-server";

export default async function HomePage(): Promise<ReactElement> {
  const jar = await cookies();
  const isAuthenticated = jar.has(ACCESS_COOKIE) || jar.has(REFRESH_COOKIE);

  return <LandingPage isAuthenticated={isAuthenticated} />;
}
