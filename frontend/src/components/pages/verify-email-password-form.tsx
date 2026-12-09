"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Alert,
  Button,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";

interface VerifyEmailPasswordFormProps {
  passwordUpdateToken: string;
}

export function VerifyEmailPasswordForm({ passwordUpdateToken }: VerifyEmailPasswordFormProps) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (newPassword.length < 8 || newPassword.length > 72) {
      setErrorMessage("Password must be between 8 and 72 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/verify-email-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: passwordUpdateToken,
          newPassword,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        updated?: boolean;
        message?: string;
      };

      if (!response.ok || !data.updated) {
        setErrorMessage(data.message ?? "Unable to update password. Please try again.");
        return;
      }

      setSuccessMessage(data.message ?? "Your password has been updated. You can now sign in.");
    } catch {
      setErrorMessage("Unable to reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (successMessage) {
    return (
      <Stack spacing={2.5} width="100%">
        <Alert severity="success" sx={{ textAlign: "left" }}>
          {successMessage}
        </Alert>
        <Link href="/login" style={{ width: "100%", textDecoration: "none" }}>
          <Button variant="contained" size="large" fullWidth>
            Go to Sign In
          </Button>
        </Link>
      </Stack>
    );
  }

  return (
    <Stack
      component="form"
      onSubmit={handleSubmit}
      spacing={2.5}
      width="100%"
      textAlign="left"
    >
      <Typography variant="subtitle1" fontWeight={600} textAlign="center">
        Set your account password
      </Typography>

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      <TextField
        label="New Password"
        type={showPassword ? "text" : "password"}
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        required
        fullWidth
        autoComplete="new-password"
        helperText="Use 8 to 72 characters"
        slotProps={{
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  edge="end"
                >
                  {showPassword ? <VisibilityOff /> : <Visibility />}
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />

      <TextField
        label="Confirm Password"
        type={showPassword ? "text" : "password"}
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        required
        fullWidth
        autoComplete="new-password"
      />

      <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
        {submitting ? "Updating Password..." : "Update Password"}
      </Button>
    </Stack>
  );
}
