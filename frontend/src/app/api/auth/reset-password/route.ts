import { NextResponse } from "next/server";
import { backendUrl, hasSameOrigin } from "@/lib/auth-server";

export async function POST(request: Request): Promise<NextResponse> {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }

  let body: { token?: unknown; newPassword?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  if (typeof body.token !== "string" || !body.token.trim()) {
    return NextResponse.json({ message: "Password reset token is required." }, { status: 400 });
  }

  if (
    typeof body.newPassword !== "string" ||
    body.newPassword.length < 8 ||
    body.newPassword.length > 72
  ) {
    return NextResponse.json(
      { message: "Password must be between 8 and 72 characters." },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(backendUrl("notification/reset-password"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token: body.token.trim(), newPassword: body.newPassword }),
      cache: "no-store",
    });

    const data = (await upstream.json().catch(() => null)) as {
      updated?: boolean;
      message?: string;
    } | null;

    if (!upstream.ok) {
      const message =
        typeof data?.message === "string"
          ? data.message
          : upstream.status >= 500
            ? "Password reset service is temporarily unavailable."
            : "Unable to reset password.";
      return NextResponse.json({ message }, { status: upstream.status });
    }

    return NextResponse.json({
      updated: Boolean(data?.updated),
      message: data?.message ?? "Your password has been updated. You can now sign in.",
    });
  } catch {
    return NextResponse.json(
      { message: "Password reset service is unavailable." },
      { status: 502 },
    );
  }
}
