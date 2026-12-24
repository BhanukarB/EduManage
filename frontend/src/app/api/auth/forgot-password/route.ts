import { NextResponse } from "next/server";
import { proxyAuthJsonPost } from "@/lib/auth-server";

export async function POST(request: Request): Promise<NextResponse> {
  return proxyAuthJsonPost<{ email: string }, { sent?: boolean; message?: string }>(request, {
    endpoint: "notification/forgot-password",
    unavailable5xx: "Password reset service is temporarily unavailable.",
    unavailableNetwork: "Password reset service is unavailable.",
    fallbackError: "Unable to send password reset email.",
    validate: (body) => {
      const email = typeof body.email === "string" ? body.email.trim() : "";
      return email ? { ok: true, payload: { email } } : { ok: false, message: "Email address is required." };
    },
    onSuccess: (data) =>
      NextResponse.json({
        sent: Boolean(data?.sent ?? true),
        message:
          data?.message ??
          "If an account with that email exists, we have sent a password reset link.",
      }),
  });
}
