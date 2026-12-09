"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import {
  Alert,
  Box,
  Button,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";

interface ResetPasswordFormProps {
  token: string;
}

export function ResetPasswordForm({ token }: ResetPasswordFormProps): ReactElement {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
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
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        updated?: boolean;
        message?: string;
      };

      if (!response.ok || !data.updated) {
        setErrorMessage(data.message ?? "Unable to reset password. Please try again.");
        return;
      }

      setSuccessMessage(data.message ?? "Your password has been updated. You can now sign in.");
    } catch {
      setErrorMessage("Unable to reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 3, sm: 4.5 },
        border: "1px solid",
        borderColor: "divider",
        borderRadius: "20px",
        bgcolor: "background.paper",
        boxShadow: "0 4px 16px rgba(15, 23, 42, 0.06), 0 16px 36px rgba(15, 23, 42, 0.06)",
      }}
    >
      {successMessage ? (
        <Stack spacing={2.5}>
          <Typography variant="h4" component="h1" fontWeight={700}>
            Password updated
          </Typography>
          <Alert severity="success">{successMessage}</Alert>
          <Link href="/login" style={{ width: "100%", textDecoration: "none" }}>
            <Button variant="contained" size="large" fullWidth sx={{ height: 48 }}>
              Go to Sign In
            </Button>
          </Link>
        </Stack>
      ) : (
        <Stack spacing={2.5} component="form" onSubmit={handleSubmit}>
          <Box>
            <Typography variant="h4" component="h1" fontWeight={700}>
              Reset your password
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75 }}>
              Enter a new password for your EdBook account.
            </Typography>
          </Box>

          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

          <TextField
            label="New Password"
            type={showPassword ? "text" : "password"}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
            fullWidth
            autoFocus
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
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
            fullWidth
            autoComplete="new-password"
          />

          <Button
            type="submit"
            variant="contained"
            size="large"
            fullWidth
            disabled={submitting}
            sx={{ height: 48, fontSize: "0.9375rem" }}
          >
            {submitting ? "Updating Password…" : "Update Password"}
          </Button>

          <Box sx={{ textAlign: "center" }}>
            <Link href="/login" style={{ textDecoration: "none" }}>
              <Typography component="span" variant="body2" color="primary" fontWeight={600}>
                Back to sign in
              </Typography>
            </Link>
          </Box>
        </Stack>
      )}
    </Paper>
  );
}
