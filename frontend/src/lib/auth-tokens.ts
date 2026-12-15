import type { NextResponse } from "next/server";

export const ACCESS_COOKIE = "cm_access";
export const REFRESH_COOKIE = "cm_refresh";

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const REFRESH_SKEW_SECONDS = 30;

export interface JwtClaims {
  sub?: unknown;
  userId?: unknown;
  roles?: unknown;
  role_names?: unknown;
  email?: unknown;
  orgId?: unknown;
  branchId?: unknown;
  exp?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export function decodeTokenClaims(token?: string): JwtClaims | null {
  if (!token) return null;
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as JwtClaims;
  } catch {
    return null;
  }
}

export function isNearExpiry(token: string): boolean {
  const expiry = decodeTokenClaims(token)?.exp;
  return typeof expiry !== "number" || expiry <= Date.now() / 1000 + REFRESH_SKEW_SECONDS;
}

export function isExpired(token: string): boolean {
  const expiry = decodeTokenClaims(token)?.exp;
  return typeof expiry !== "number" || expiry <= Date.now() / 1000;
}

export function backendUrl(path: string): string {
  const baseUrl = process.env.BACKEND_API_URL ?? "http://localhost:3003/api";
  return `${baseUrl.replace(/\/$/, "")}/${path.replace(/^\/+/, "")}`;
}

function cookieOptions(maxAge: number): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}

export function setTokenCookies(response: NextResponse, pair: TokenPair): void {
  response.cookies.set(ACCESS_COOKIE, pair.accessToken, cookieOptions(ACCESS_TTL_SECONDS));
  response.cookies.set(REFRESH_COOKIE, pair.refreshToken, cookieOptions(REFRESH_TTL_SECONDS));
}

export function clearTokenCookies(response: NextResponse): void {
  response.cookies.set(ACCESS_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
}

const refreshInFlight = new Map<string, Promise<TokenPair | null>>();

export async function refreshTokens(refreshToken: string): Promise<TokenPair | null> {
  const pending = refreshInFlight.get(refreshToken);
  if (pending) return pending;

  const task = requestTokenRefresh(refreshToken);
  refreshInFlight.set(refreshToken, task);
  try {
    return await task;
  } finally {
    refreshInFlight.delete(refreshToken);
  }
}

async function requestTokenRefresh(refreshToken: string): Promise<TokenPair | null> {
  let response: Response;
  try {
    response = await fetch(backendUrl("auth/refresh"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
  } catch {
    throw new Error("Refresh service unavailable");
  }
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as Partial<TokenPair>;
    if (typeof body.accessToken !== "string" || typeof body.refreshToken !== "string") return null;
    return { accessToken: body.accessToken, refreshToken: body.refreshToken };
  } catch {
    return null;
  }
}
