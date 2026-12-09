import Link from "next/link";
import { Alert, Box, Button, Card, CardContent, Container, Stack, Typography } from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import { backendUrl } from "@/lib/auth-server";
import { VerifyEmailPasswordForm } from "@/components/pages/verify-email-password-form";

export const dynamic = "force-dynamic";

interface VerifyEmailPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

interface VerificationResult {
  verified: boolean;
  status: "verified" | "already_verified" | "error";
  message: string;
  requiresPasswordUpdate?: boolean;
  passwordUpdateToken?: string;
}

async function verifyToken(token: string | undefined): Promise<VerificationResult> {
  if (!token) {
    return {
      verified: false,
      status: "error",
      message: "Verification token is missing from the link.",
    };
  }

  try {
    const response = await fetch(backendUrl("notification/verify-email"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
      cache: "no-store",
    });

    const data = (await response.json().catch(() => ({}))) as {
      verified?: boolean;
      status?: "verified" | "already_verified";
      message?: string;
      requiresPasswordUpdate?: boolean;
      passwordUpdateToken?: string;
    };

    if (!response.ok || !data.verified) {
      return {
        verified: false,
        status: "error",
        message: data.message ?? "This verification link is invalid or has expired.",
      };
    }

    return {
      verified: true,
      status: data.status ?? "verified",
      message: data.message ?? "Your email address has been verified.",
      requiresPasswordUpdate: Boolean(data.requiresPasswordUpdate),
      passwordUpdateToken: data.passwordUpdateToken,
    };
  } catch {
    return {
      verified: false,
      status: "error",
      message: "Unable to reach the verification service. Please try again later.",
    };
  }
}

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const resolvedParams = await searchParams;
  const rawToken = Array.isArray(resolvedParams.token)
    ? resolvedParams.token[0]
    : resolvedParams.token;
  const result = await verifyToken(rawToken);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        bgcolor: "background.default",
        py: 6,
      }}
    >
      <Container maxWidth="sm">
        <Card elevation={2} sx={{ borderRadius: 3 }}>
          <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
            <Stack spacing={3} alignItems="center" textAlign="center">
              <Box
                component="img"
                src="/edbook-logo.png"
                alt="EdBook logo"
                sx={{ height: 42, width: "auto" }}
              />

              {result.verified ? (
                <CheckCircleOutlineIcon color="success" sx={{ fontSize: 56 }} />
              ) : (
                <ErrorOutlineIcon color="error" sx={{ fontSize: 56 }} />
              )}

              <Typography variant="h5" fontWeight={700}>
                {result.status === "already_verified"
                  ? "Email Already Verified"
                  : result.verified
                    ? "Email Verified"
                    : "Verification Failed"}
              </Typography>

              <Alert
                severity={result.verified ? "success" : "error"}
                sx={{ width: "100%", textAlign: "left" }}
              >
                {result.message}
              </Alert>

              {result.verified && result.requiresPasswordUpdate && result.passwordUpdateToken ? (
                <VerifyEmailPasswordForm passwordUpdateToken={result.passwordUpdateToken} />
              ) : (
                <Link href="/login" style={{ width: "100%", textDecoration: "none" }}>
                  <Button variant="contained" size="large" fullWidth>
                    Go to Sign In
                  </Button>
                </Link>
              )}
            </Stack>
          </CardContent>
        </Card>
      </Container>
    </Box>
  );
}
