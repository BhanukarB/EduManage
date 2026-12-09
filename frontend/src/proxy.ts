import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearTokenCookies,
  isNearExpiry,
  refreshTokens,
  setTokenCookies,
} from "@/lib/auth-tokens";

function redirectToLogin(request: NextRequest, clearCookies = false): NextResponse {
  const response = NextResponse.redirect(new URL("/login", request.url));
  if (clearCookies) clearTokenCookies(response);
  return response;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!accessToken && !refreshToken) {
    return redirectToLogin(request);
  }

  if (accessToken && !isNearExpiry(accessToken)) {
    return NextResponse.next();
  }

  if (!refreshToken) {
    return redirectToLogin(request, true);
  }

  try {
    const pair = await refreshTokens(refreshToken);
    if (!pair) {
      return redirectToLogin(request, true);
    }

    // Forward rotated cookies to downstream Server Components in the same request.
    request.cookies.set(ACCESS_COOKIE, pair.accessToken);
    request.cookies.set(REFRESH_COOKIE, pair.refreshToken);

    const response = NextResponse.next({ request });
    setTokenCookies(response, pair);
    return response;
  } catch {
    return NextResponse.next();
  }
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/branches/:path*",
    "/academic-sessions/:path*",
    "/members/:path*",
    "/subjects/:path*",
    "/org-page/:path*",
    "/classes/:path*",
    "/staff/:path*",
    "/students/:path*",
    "/timings/:path*",
    "/organisations/:path*",
    "/role-manager/:path*",
    "/my-classes/:path*",
  ],
};
