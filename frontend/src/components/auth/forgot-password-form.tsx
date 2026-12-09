"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

export function ForgotPasswordForm(): ReactElement {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Please enter your email address.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        sent?: boolean;
        message?: string;
      };

      if (!response.ok) {
        setErrorMessage(data.message ?? "Unable to send password reset email. Please try again.");
        return;
      }

      setSuccessMessage(
        data.message ??
          "If an account with that email exists, we have sent a password reset link.",
      );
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
      <Stack spacing={2.75} component="form" onSubmit={handleSubmit}>
        <Box>
          <Typography variant="h4" component="h1" fontWeight={700} sx={{ color: "text.primary" }}>
            Forgot password?
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.75 }}>
            Enter your email address and we&apos;ll send you a link to reset your password.
          </Typography>
        </Box>

        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        {successMessage ? <Alert severity="success">{successMessage}</Alert> : null}

        {!successMessage ? (
          <>
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              fullWidth
              autoFocus
            />
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              disabled={submitting}
              sx={{ height: 48, fontSize: "0.9375rem" }}
            >
              {submitting ? "Sending reset link…" : "Send reset link"}
            </Button>
          </>
        ) : null}

        <Box sx={{ textAlign: "center" }}>
          <Link
            href="/login"
            style={{ fontSize: "0.875rem", fontWeight: 500, textDecoration: "none" }}
          >
            <Typography component="span" variant="body2" color="primary" fontWeight={600}>
              Back to sign in
            </Typography>
          </Link>
        </Box>
      </Stack>
    </Paper>
  );
}
