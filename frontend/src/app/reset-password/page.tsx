import Link from "next/link";
import type { ReactElement } from "react";
import { Alert, Box, Button, Container, Paper, Stack, Typography } from "@mui/material";
import { BrandLockup } from "@/components/layout/brand-logo";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const dynamic = "force-dynamic";

interface ResetPasswordPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps): Promise<ReactElement> {
  const resolvedParams = await searchParams;
  const rawToken = Array.isArray(resolvedParams.token)
    ? resolvedParams.token[0]
    : resolvedParams.token;
  const token = rawToken?.trim() ?? "";

  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        px: { xs: 2, sm: 3 },
        py: { xs: 4, sm: 6 },
        bgcolor: "background.default",
        backgroundImage: [
          "radial-gradient(circle at 18% 18%, rgba(27, 67, 112, 0.12), transparent 45%)",
          "radial-gradient(circle at 82% 82%, rgba(46, 138, 153, 0.14), transparent 46%)",
        ].join(", "),
      }}
    >
      <Container maxWidth={false} sx={{ maxWidth: 440, px: 0 }}>
        <Stack spacing={3} alignItems="center">
          <Link href="/" style={{ textDecoration: "none", display: "inline-flex" }}>
            <BrandLockup size="lg" subtitle="School & Coaching Operations" />
          </Link>
          <Box sx={{ width: "100%" }}>
            {token ? (
              <ResetPasswordForm token={token} />
            ) : (
              <Paper
                elevation={0}
                sx={{
                  p: { xs: 3, sm: 4.5 },
                  border: "1px solid",
                  borderColor: "divider",
                  borderRadius: "20px",
                  bgcolor: "background.paper",
                }}
              >
                <Stack spacing={2.5}>
                  <Typography variant="h5" component="h1" fontWeight={700}>
                    Invalid reset link
                  </Typography>
                  <Alert severity="error">
                    Password reset token is missing from the link. Please request a new reset link.
                  </Alert>
                  <Link href="/forgot-password" style={{ width: "100%", textDecoration: "none" }}>
                    <Button variant="contained" size="large" fullWidth>
                      Request a new link
                    </Button>
                  </Link>
                </Stack>
              </Paper>
            )}
          </Box>
        </Stack>
      </Container>
    </Box>
  );
}
