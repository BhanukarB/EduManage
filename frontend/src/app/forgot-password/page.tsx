import Link from "next/link";
import type { ReactElement } from "react";
import { Box, Container, Stack } from "@mui/material";
import { BrandLockup } from "@/components/layout/brand-logo";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export default function ForgotPasswordPage(): ReactElement {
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
            <ForgotPasswordForm />
          </Box>
        </Stack>
      </Container>
    </Box>
  );
}
