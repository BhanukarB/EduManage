import { NextResponse } from "next/server";
import { proxyAuthJsonPost, setTokenCookies } from "@/lib/auth-server";

export async function POST(request: Request): Promise<NextResponse> {
  return proxyAuthJsonPost<{ email: string; password: string }, { accessToken?: unknown; refreshToken?: unknown }>(
    request,
    {
      endpoint: "auth/login",
      unavailable5xx: "Sign-in service is temporarily unavailable.",
      unavailableNetwork: "Sign-in service is unavailable.",
      fallbackError: "Unable to sign in.",
      validate: (body) =>
        typeof body.email === "string" && typeof body.password === "string"
          ? { ok: true, payload: { email: body.email, password: body.password } }
          : { ok: false, message: "Email and password are required." },
      onErrorStatus: (status) => (status === 401 ? "The email or password you entered is incorrect." : null),
      onSuccess: async (data) => {
        if (typeof data?.accessToken !== "string" || typeof data?.refreshToken !== "string") {
          return NextResponse.json({ message: "The sign-in service returned an invalid response." }, { status: 502 });
        }
        const response = NextResponse.json({ ok: true });
        await setTokenCookies(response, { accessToken: data.accessToken, refreshToken: data.refreshToken });
        return response;
      },
    },
  );
}
