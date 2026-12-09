"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { clearApiReads } from "@/lib/api";

/**
 * Interactive sign-in form for the public login page.
 */
export function LoginForm(): ReactElement {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.message ?? "We couldn't sign you in. Check your details and try again.");
        return;
      }

      clearApiReads();
      router.push("/dashboard");
    } catch {
      setError("We couldn't reach the sign-in service. Please try again.");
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
            Welcome back
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.75 }}>
            Sign in to continue to your workspace.
          </Typography>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}

        <TextField
          label="Email address"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          fullWidth
          autoFocus
        />
        <TextField
          label="Password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          fullWidth
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((visible) => !visible)}
                    edge="end"
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
        <Box sx={{ display: "flex", justifyContent: "flex-end", mt: -1 }}>
          <Link href="/forgot-password" style={{ textDecoration: "none" }}>
            <Typography component="span" variant="body2" color="primary" fontWeight={600}>
              Forgot password?
            </Typography>
          </Link>
        </Box>
        <Button
          type="submit"
          variant="contained"
          size="large"
          fullWidth
          disabled={submitting}
          sx={{ height: 48, fontSize: "0.9375rem", mt: 0.5 }}
        >
          {submitting ? "Signing in…" : "Sign in"}
        </Button>
      </Stack>
    </Paper>
  );
}
