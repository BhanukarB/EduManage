"use client";

import { deregisterPush } from "@/lib/firebase-messaging";
import { clearApiReads } from "@/lib/api";
import { clearLegacyContextStorage } from "@/lib/workspace-context";
import { useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Button, IconButton, Tooltip } from "@mui/material";
import LogoutOutlined from "@mui/icons-material/LogoutOutlined";

interface SignOutButtonProps {
  fullWidth?: boolean;
  compact?: boolean;
  variant?: "text" | "outlined";
  centered?: boolean;
}

export function SignOutButton({
  fullWidth = false,
  compact = false,
  variant = "text",
  centered = false,
}: SignOutButtonProps): ReactElement {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut(): Promise<void> {
    setBusy(true);
    try {
      window.dispatchEvent(new Event("cm-logout"));
      clearApiReads();
      clearLegacyContextStorage();
      await deregisterPush().catch(() => {});
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (response.ok) localStorage.setItem("cm_logout", String(Date.now()));
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  if (compact) return <Tooltip title="Log out"><IconButton aria-label="Log out" onClick={signOut} disabled={busy} color="error"><LogoutOutlined /></IconButton></Tooltip>;
  return (
    <Button
      onClick={signOut}
      disabled={busy}
      variant={variant}
      color="error"
      startIcon={<LogoutOutlined />}
      fullWidth={fullWidth}
      sx={{
        ...(fullWidth && !centered ? { justifyContent: "flex-start" } : {}),
        ...(variant === "outlined"
          ? {
              borderColor: "rgba(220, 38, 38, 0.28)",
              "&:hover": { borderColor: "error.main", bgcolor: "rgba(220, 38, 38, 0.04)" },
            }
          : {}),
      }}
    >
      {busy ? "Logging out…" : "Log out"}
    </Button>
  );
}
