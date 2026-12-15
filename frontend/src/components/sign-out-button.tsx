"use client";

import { deregisterPush } from "@/lib/firebase-messaging";
import { clearApiReads } from "@/lib/api";
import { clearLegacyContextStorage } from "@/lib/workspace-context";
import { useState } from "react";
import { Button, IconButton, Tooltip } from "@mui/material";
import LogoutOutlined from "@mui/icons-material/LogoutOutlined";

export function SignOutButton({ fullWidth = false, compact = false }: { fullWidth?: boolean; compact?: boolean }) {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    try {
      window.dispatchEvent(new Event("cm-logout"));
      clearApiReads();
      clearLegacyContextStorage();
      await deregisterPush().catch(() => {});
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (response.ok) localStorage.setItem("cm_logout", String(Date.now()));
    } finally {
      window.location.assign("/login");
    }
  }

  if (compact) return <Tooltip title="Log out"><IconButton aria-label="Log out" onClick={signOut} disabled={busy} color="error"><LogoutOutlined /></IconButton></Tooltip>;
  return <Button onClick={signOut} disabled={busy} variant="text" color="error" startIcon={<LogoutOutlined />} fullWidth={fullWidth} sx={fullWidth ? { justifyContent: "flex-start" } : undefined}>{busy ? "Logging out…" : "Log out"}</Button>;
}
