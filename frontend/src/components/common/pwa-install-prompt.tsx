"use client";

import { useEffect, useState, useSyncExternalStore, type ReactElement } from "react";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import DownloadOutlined from "@mui/icons-material/DownloadOutlined";
import { Box, Button, IconButton, Paper, Stack, Typography, useMediaQuery, useTheme } from "@mui/material";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface RelatedApplication {
  platform: string;
  url?: string;
  id?: string;
}

type NavigatorWithRelatedApps = Navigator & {
  standalone?: boolean;
  getInstalledRelatedApps?: () => Promise<RelatedApplication[]>;
};

const DISMISS_KEY = "edbook_pwa_install_dismissed";

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

const emptySubscribe = (): (() => void) => () => {};

export function PwaInstallPrompt(): ReactElement | null {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installedInBrowser, setInstalledInBrowser] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);

  const standaloneMode = useSyncExternalStore(emptySubscribe, isStandaloneMode, () => false);
  const showIosHint = useSyncExternalStore(emptySubscribe, isIosSafariBrowser, () => false);
  const dismissedInStorage = useSyncExternalStore(
    emptySubscribe,
    () => typeof window !== "undefined" && window.sessionStorage.getItem(DISMISS_KEY) === "1",
    () => false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || standaloneMode) return;

    const nav = window.navigator as NavigatorWithRelatedApps;
    if (typeof nav.getInstalledRelatedApps === "function") {
      nav.getInstalledRelatedApps()
        .then((apps) => {
          if (apps.length > 0) {
            setInstalledInBrowser(true);
            setDeferredPrompt(null);
          }
        })
        .catch(() => {
          // Ignore unsupported environments.
        });
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore service worker registration errors in unsupported contexts.
      });
    }

    const handleBeforeInstallPrompt = (event: Event): void => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = (): void => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [standaloneMode]);

  if (
    !isMobile ||
    standaloneMode ||
    installed ||
    dismissed ||
    dismissedInStorage ||
    (!deferredPrompt && !showIosHint && !installedInBrowser)
  ) {
    return null;
  }

  const handleDismiss = (): void => {
    setDismissed(true);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    }
  };

  const handleInstall = async (): Promise<void> => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Box
      role="region"
      aria-label="Install EdBook app"
      sx={{
        position: "fixed",
        bottom: 12,
        left: 12,
        right: 12,
        zIndex: (t) => t.zIndex.modal - 1,
        display: { xs: "block", md: "none" },
      }}
    >
      <Paper
        elevation={6}
        sx={{
          p: 1.5,
          borderRadius: 2.5,
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
        }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box
            component="img"
            src="/edbook-icon-maskable-192.png?v=12"
            alt="EdBook"
            sx={{ width: 40, height: 40, borderRadius: 1.5, flexShrink: 0 }}
          />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" fontWeight={700} noWrap>
              {installedInBrowser ? "EdBook app installed" : "Install EdBook"}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              {installedInBrowser
                ? "Tap Chrome's menu (⋮) and choose 'Open in EdBook'."
                : deferredPrompt
                  ? "Download the web app for faster mobile access."
                  : "Tap Share, then 'Add to Home Screen' to install."}
            </Typography>
          </Box>
          {deferredPrompt && !installedInBrowser && (
            <Button
              variant="contained"
              size="small"
              startIcon={<DownloadOutlined />}
              disabled={installing}
              onClick={() => void handleInstall()}
              sx={{ flexShrink: 0 }}
            >
              Install
            </Button>
          )}
          <IconButton
            size="small"
            aria-label="Dismiss install prompt"
            onClick={handleDismiss}
          >
            <CloseOutlined fontSize="small" />
          </IconButton>
        </Stack>
      </Paper>
    </Box>
  );
}
