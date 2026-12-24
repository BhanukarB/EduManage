import { NextResponse } from "next/server";
import { proxyAuthJsonPost } from "@/lib/auth-server";

export async function POST(request: Request): Promise<NextResponse> {
  return proxyAuthJsonPost<{ token: string; newPassword: string }, { updated?: boolean; message?: string }>(request, {
    endpoint: "notification/reset-password",
    unavailable5xx: "Password reset service is temporarily unavailable.",
    unavailableNetwork: "Password reset service is unavailable.",
    fallbackError: "Unable to reset password.",
    validate: (body) => {
      if (typeof body.token !== "string" || !body.token.trim()) {
        return { ok: false, message: "Password reset token is required." };
      }
      if (typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 72) {
        return { ok: false, message: "Password must be between 8 and 72 characters." };
      }
      return { ok: true, payload: { token: body.token.trim(), newPassword: body.newPassword } };
    },
    onSuccess: (data) =>
      NextResponse.json({
        updated: Boolean(data?.updated),
        message: data?.message ?? "Your password has been updated. You can now sign in.",
      }),
  });
}
