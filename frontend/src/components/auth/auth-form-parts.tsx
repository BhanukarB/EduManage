"use client";

import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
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
  type TextFieldProps,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";

export function AuthCard({ children }: { children: ReactNode }): ReactElement {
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
      {children}
    </Paper>
  );
}

interface PasswordFieldProps extends Omit<TextFieldProps, "type"> {
  showPassword: boolean;
  onToggleVisibility?: () => void;
}

export function PasswordField({
  showPassword,
  onToggleVisibility,
  slotProps,
  ...props
}: PasswordFieldProps): ReactElement {
  return (
    <TextField
      {...props}
      type={showPassword ? "text" : "password"}
      fullWidth
      slotProps={
        onToggleVisibility
          ? {
              ...slotProps,
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={onToggleVisibility}
                      edge="end"
                    >
                      {showPassword ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }
          : slotProps
      }
    />
  );
}

interface SetPasswordFormProps {
  endpoint: string;
  token: string;
  fallbackError: string;
  submittingLabel: string;
  submitLabel: string;
  header: ReactNode;
  footer?: ReactNode;
  autoFocus?: boolean;
  fullHeightButton?: boolean;
  successHeader?: ReactNode;
}

export function SetPasswordForm({
  endpoint,
  token,
  fallbackError,
  submittingLabel,
  submitLabel,
  header,
  footer,
  autoFocus = false,
  fullHeightButton = false,
  successHeader,
}: SetPasswordFormProps): ReactElement {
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
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        updated?: boolean;
        message?: string;
      };
      if (!response.ok || !data.updated) {
        setErrorMessage(data.message ?? fallbackError);
        return;
      }
      setSuccessMessage(data.message ?? "Your password has been updated. You can now sign in.");
    } catch {
      setErrorMessage("Unable to reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (successMessage) {
    return (
      <Stack spacing={2.5} width="100%">
        {successHeader}
        <Alert severity="success" sx={{ textAlign: "left" }}>
          {successMessage}
        </Alert>
        <Link href="/login" style={{ width: "100%", textDecoration: "none" }}>
          <Button variant="contained" size="large" fullWidth sx={fullHeightButton ? { height: 48 } : undefined}>
            Go to Sign In
          </Button>
        </Link>
      </Stack>
    );
  }

  return (
    <Stack spacing={2.5} component="form" onSubmit={handleSubmit} width="100%" textAlign="left">
      {header}
      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

      <PasswordField
        label="New Password"
        showPassword={showPassword}
        onToggleVisibility={() => setShowPassword((prev) => !prev)}
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
        required
        autoFocus={autoFocus}
        autoComplete="new-password"
        helperText="Use 8 to 72 characters"
      />

      <PasswordField
        label="Confirm Password"
        showPassword={showPassword}
        value={confirmPassword}
        onChange={(event) => setConfirmPassword(event.target.value)}
        required
        autoComplete="new-password"
      />

      <Button
        type="submit"
        variant="contained"
        size="large"
        fullWidth
        disabled={submitting}
        sx={fullHeightButton ? { height: 48, fontSize: "0.9375rem" } : undefined}
      >
        {submitting ? submittingLabel : submitLabel}
      </Button>

      {footer ? <Box sx={{ textAlign: "center" }}>{footer}</Box> : null}
    </Stack>
  );
}
