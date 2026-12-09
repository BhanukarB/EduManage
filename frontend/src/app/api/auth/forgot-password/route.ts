import { NextResponse } from "next/server";
import { backendUrl, hasSameOrigin } from "@/lib/auth-server";

export async function POST(request: Request): Promise<NextResponse> {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ message: "Invalid request origin." }, { status: 403 });
  }

  let body: { email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid request body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email) {
    return NextResponse.json({ message: "Email address is required." }, { status: 400 });
  }

  try {
    const upstream = await fetch(backendUrl("notification/forgot-password"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email }),
      cache: "no-store",
    });

    const data = (await upstream.json().catch(() => null)) as {
      sent?: boolean;
      message?: string;
    } | null;

    if (!upstream.ok) {
      const message =
        typeof data?.message === "string"
          ? data.message
          : upstream.status >= 500
            ? "Password reset service is temporarily unavailable."
            : "Unable to send password reset email.";
      return NextResponse.json({ message }, { status: upstream.status });
    }

    return NextResponse.json({
      sent: Boolean(data?.sent ?? true),
      message:
        data?.message ??
        "If an account with that email exists, we have sent a password reset link.",
    });
  } catch {
    return NextResponse.json(
      { message: "Password reset service is unavailable." },
      { status: 502 },
    );
  }
}
