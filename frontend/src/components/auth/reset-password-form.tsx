"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import { Box, Typography } from "@mui/material";
import { AuthCard, SetPasswordForm } from "@/components/auth/auth-form-parts";

interface ResetPasswordFormProps {
  token: string;
}

export function ResetPasswordForm({ token }: ResetPasswordFormProps): ReactElement {
  return (
    <AuthCard>
      <SetPasswordForm
        endpoint="/api/auth/reset-password"
        token={token}
        fallbackError="Unable to reset password. Please try again."
        submittingLabel="Updating Password…"
        submitLabel="Update Password"
        autoFocus
        fullHeightButton
        successHeader={
          <Typography variant="h4" component="h1" fontWeight={700}>
            Password updated
          </Typography>
        }
        header={
          <Box>
            <Typography variant="h4" component="h1" fontWeight={700}>
              Reset your password
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75 }}>
              Enter a new password for your EdBook account.
            </Typography>
          </Box>
        }
        footer={
          <Link href="/login" style={{ textDecoration: "none" }}>
            <Typography component="span" variant="body2" color="primary" fontWeight={600}>
              Back to sign in
            </Typography>
          </Link>
        }
      />
    </AuthCard>
  );
}
