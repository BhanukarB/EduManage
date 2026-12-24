"use client";

import type { ReactElement } from "react";
import { Typography } from "@mui/material";
import { SetPasswordForm } from "@/components/auth/auth-form-parts";

interface VerifyEmailPasswordFormProps {
  passwordUpdateToken: string;
}

export function VerifyEmailPasswordForm({ passwordUpdateToken }: VerifyEmailPasswordFormProps): ReactElement {
  return (
    <SetPasswordForm
      endpoint="/api/auth/verify-email-password"
      token={passwordUpdateToken}
      fallbackError="Unable to update password. Please try again."
      submittingLabel="Updating Password..."
      submitLabel="Update Password"
      header={
        <Typography variant="subtitle1" fontWeight={600} textAlign="center">
          Set your account password
        </Typography>
      }
    />
  );
}
