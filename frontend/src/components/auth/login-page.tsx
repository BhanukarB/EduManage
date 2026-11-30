import Link from "next/link";
import type { ReactElement } from "react";
import { Box, Container, Stack, Typography } from "@mui/material";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import { BrandLockup } from "@/components/layout/brand-logo";
import { LoginForm } from "@/components/auth/login-form";

/**
 * Centered sign-in page for EdBook.
 */
export default function LoginPage(): ReactElement {
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        overflow: "hidden",
        px: { xs: 2, sm: 3 },
        py: { xs: 4, sm: 6 },
        bgcolor: "background.default",
        backgroundImage:
          "radial-gradient(circle at 15% 15%, rgba(27, 67, 112, 0.08), transparent 40%), radial-gradient(circle at 85% 85%, rgba(46, 138, 153, 0.08), transparent 42%)",
      }}
    >
      <Container maxWidth={false} sx={{ maxWidth: 440, px: 0, position: "relative", zIndex: 1 }}>
        <Stack spacing={3} alignItems="center">
          <Link href="/" style={{ textDecoration: "none", display: "inline-flex" }}>
            <BrandLockup size="lg" subtitle="School & Coaching Operations" />
          </Link>

          <Box sx={{ width: "100%" }}>
            <LoginForm />
          </Box>

          <Stack spacing={1} alignItems="center">
            <Link
              href="/"
              style={{
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ArrowBackOutlined sx={{ fontSize: 16, color: "primary.main" }} />
              <Typography variant="body2" fontWeight={600} sx={{ color: "primary.main" }}>
                Back to home
              </Typography>
            </Link>

            <Typography variant="caption" sx={{ color: "text.secondary", textAlign: "center" }}>
              EdBook · Built for schools and coaching academies
            </Typography>
          </Stack>
        </Stack>
      </Container>
    </Box>
  );
}
