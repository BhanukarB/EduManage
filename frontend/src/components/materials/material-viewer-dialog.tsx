"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import Fullscreen from "@mui/icons-material/Fullscreen";
import FullscreenExit from "@mui/icons-material/FullscreenExit";
import Visibility from "@mui/icons-material/Visibility";
import ZoomIn from "@mui/icons-material/ZoomIn";
import ZoomOut from "@mui/icons-material/ZoomOut";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { extractErrorMessage, fetchApiBlob } from "@/lib/api";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

interface MaterialViewerDialogProps {
  contentPath: string;
  title: string;
}

export function MaterialViewerDialog({ contentPath, title }: MaterialViewerDialogProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogPaperRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  useEffect(() => {
    if (!open) return;
    const handleFullscreenChange = (): void => {
      if (!document.fullscreenElement) {
        setIsFullScreen(false);
      } else if (document.fullscreenElement === dialogPaperRef.current) {
        setIsFullScreen(true);
      }
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [open]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (zoom > 1 && container.scrollWidth > container.clientWidth) {
      container.scrollLeft = (container.scrollWidth - container.clientWidth) / 2;
    } else {
      container.scrollLeft = 0;
    }
  }, [zoom, isFullScreen]);

  const handleOpen = async (): Promise<void> => {
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const blob = await fetchApiBlob(contentPath);
      setObjectUrl(URL.createObjectURL(blob));
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "The file could not be opened."));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = (): void => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setOpen(false);
    setIsFullScreen(false);
    setZoom(1);
    setError(null);
    setObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  };

  const handleZoomOut = (): void => {
    setZoom((current) => Math.max(MIN_ZOOM, Number((current - ZOOM_STEP).toFixed(2))));
  };

  const handleZoomIn = (): void => {
    setZoom((current) => Math.min(MAX_ZOOM, Number((current + ZOOM_STEP).toFixed(2))));
  };

  const handleToggleFullScreen = async (): Promise<void> => {
    if (isFullScreen) {
      if (typeof document !== "undefined" && document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit errors and still restore dialog size.
        }
      }
      setIsFullScreen(false);
      return;
    }

    setIsFullScreen(true);
    const target = dialogPaperRef.current;
    if (target && typeof target.requestFullscreen === "function" && !document.fullscreenElement) {
      try {
        await target.requestFullscreen();
      } catch {
        // Fallback to viewport full-screen dialog if browser denies/lacks Fullscreen API.
      }
    }
  };

  const fullScreenLabel = isFullScreen ? "Exit full screen" : "Full screen";

  return (
    <>
      <Button size="small" variant="outlined" startIcon={<Visibility />} onClick={() => void handleOpen()}>
        Open file
      </Button>
      <Dialog
        open={open}
        onClose={handleClose}
        fullScreen={isFullScreen}
        fullWidth={!isFullScreen}
        maxWidth="lg"
        slotProps={{
          paper: {
            ref: dialogPaperRef,
            sx: isFullScreen
              ? {
                  "&.MuiDialog-paperFullScreen": {
                    borderRadius: 0,
                    m: 0,
                    maxHeight: "100dvh",
                    width: "100%",
                    height: "100dvh",
                  },
                }
              : undefined,
          },
        }}
      >
        <DialogTitle
          component="div"
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
          }}
        >
          <Typography variant="h6" component="h2" noWrap sx={{ minWidth: 0, flex: 1 }}>
            {title}
          </Typography>
          <Stack direction="row" alignItems="center" spacing={0.5} sx={{ flexShrink: 0 }}>
            <Tooltip title="Zoom out">
              <span>
                <IconButton
                  aria-label="Zoom out"
                  onClick={handleZoomOut}
                  disabled={loading || !objectUrl || zoom <= MIN_ZOOM}
                  size="small"
                >
                  <ZoomOut />
                </IconButton>
              </span>
            </Tooltip>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ minWidth: 38, textAlign: "center", fontWeight: 600, userSelect: "none" }}
            >
              {Math.round(zoom * 100)}%
            </Typography>
            <Tooltip title="Zoom in">
              <span>
                <IconButton
                  aria-label="Zoom in"
                  onClick={handleZoomIn}
                  disabled={loading || !objectUrl || zoom >= MAX_ZOOM}
                  size="small"
                >
                  <ZoomIn />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={fullScreenLabel}>
              <IconButton
                aria-label={fullScreenLabel}
                onClick={() => void handleToggleFullScreen()}
                size="small"
              >
                {isFullScreen ? <FullscreenExit /> : <Fullscreen />}
              </IconButton>
            </Tooltip>
          </Stack>
        </DialogTitle>
        <DialogContent
          dividers
          onContextMenu={(event) => event.preventDefault()}
          sx={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            overflow: error ? "auto" : "hidden",
            height: isFullScreen ? "auto" : { xs: "70dvh", md: "78dvh" },
            flex: isFullScreen ? 1 : undefined,
            p: 0,
            bgcolor: "grey.100",
          }}
        >
          {loading && (
            <Box sx={{ flex: 1, height: "100%", display: "grid", placeItems: "center" }}>
              <CircularProgress aria-label="Loading file" />
            </Box>
          )}
          {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
          {objectUrl && !loading && (
            <Box
              ref={scrollContainerRef}
              sx={{
                position: "absolute",
                inset: 0,
                overflow: zoom > 1 ? "auto" : "hidden",
              }}
            >
              <Box
                sx={{
                  position: "relative",
                  overflow: "hidden",
                  width: zoom > 1 ? `${zoom * 100}%` : "100%",
                  height: zoom > 1 ? `${zoom * 100}%` : "100%",
                }}
              >
                <Box
                  component="iframe"
                  title={title}
                  src={`${objectUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                  sx={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    display: "block",
                    width: `${100 / zoom}%`,
                    height: `${100 / zoom}%`,
                    transform: zoom === 1 ? "none" : `scale(${zoom})`,
                    transformOrigin: "top left",
                    border: 0,
                    bgcolor: "common.white",
                  }}
                />
              </Box>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={handleClose}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
