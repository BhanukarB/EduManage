"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import Close from "@mui/icons-material/Close";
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
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { extractErrorMessage, fetchApiBlob } from "@/lib/api";
import {
  buildViewerHtmlDocument,
  convertDocxToHtml,
  convertPptxToHtml,
  convertSpreadsheetToHtml,
} from "./material-converters";
import { PdfCanvasViewer } from "./pdf-canvas-viewer";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const XLS_MIME_TYPE = "application/vnd.ms-excel";
const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

type ViewerContent =
  | { kind: "pdf"; data: ArrayBuffer }
  | { kind: "image"; objectUrl: string }
  | { kind: "text"; text: string }
  | { kind: "html"; rawHtml: string };

interface MaterialViewerDialogProps {
  contentPath: string;
  title: string;
  autoOpen?: boolean;
  onAutoOpened?: () => void;
}

async function resolveZipFallbackContent(arrayBuffer: ArrayBuffer): Promise<ViewerContent | null> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(arrayBuffer);

  if (zip.file("word/document.xml")) {
    return { kind: "html", rawHtml: await convertDocxToHtml(arrayBuffer) };
  }
  if (zip.file("xl/workbook.xml")) {
    return { kind: "html", rawHtml: await convertSpreadsheetToHtml(arrayBuffer) };
  }
  if (zip.file("ppt/presentation.xml")) {
    return { kind: "html", rawHtml: await convertPptxToHtml(arrayBuffer) };
  }
  return null;
}

async function resolveViewerContent(blob: Blob): Promise<ViewerContent> {
  const mimeType = blob.type.split(";")[0].trim().toLowerCase();

  if (mimeType === "application/pdf" || mimeType === "application/x-pdf") {
    return { kind: "pdf", data: await blob.arrayBuffer() };
  }

  if (mimeType.startsWith("image/")) {
    return { kind: "image", objectUrl: URL.createObjectURL(blob) };
  }

  if (mimeType === "text/plain" || mimeType === "text/csv" || mimeType === "text/markdown") {
    return { kind: "text", text: await blob.text() };
  }

  if (mimeType === DOCX_MIME_TYPE) {
    return { kind: "html", rawHtml: await convertDocxToHtml(await blob.arrayBuffer()) };
  }

  if (mimeType === XLS_MIME_TYPE || mimeType === XLSX_MIME_TYPE) {
    return { kind: "html", rawHtml: await convertSpreadsheetToHtml(await blob.arrayBuffer()) };
  }

  if (mimeType === PPTX_MIME_TYPE) {
    return { kind: "html", rawHtml: await convertPptxToHtml(await blob.arrayBuffer()) };
  }

  if (mimeType === "application/zip" || mimeType === "application/x-zip-compressed") {
    try {
      const resolvedZip = await resolveZipFallbackContent(await blob.arrayBuffer());
      if (resolvedZip) return resolvedZip;
    } catch {
      // Fall through to unsupported error.
    }
  }

  // Fallback sniffing when storage returns application/octet-stream or an empty MIME type.
  if (!mimeType || mimeType === "application/octet-stream") {
    const headerBytes = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
    const headerAscii = String.fromCharCode(...headerBytes);
    if (headerAscii.startsWith("%PDF-")) {
      return {
        kind: "pdf",
        data: await blob.arrayBuffer(),
      };
    }

    if (headerBytes[0] === 0x50 && headerBytes[1] === 0x4b) {
      try {
        const resolvedZip = await resolveZipFallbackContent(await blob.arrayBuffer());
        if (resolvedZip) return resolvedZip;
      } catch {
        // Fall through to other checks.
      }
    }

    // Legacy OLE2 compound document (e.g. .xls)
    if (
      headerBytes[0] === 0xd0 &&
      headerBytes[1] === 0xcf &&
      headerBytes[2] === 0x11 &&
      headerBytes[3] === 0xe0
    ) {
      try {
        return { kind: "html", rawHtml: await convertSpreadsheetToHtml(await blob.arrayBuffer()) };
      } catch {
        // Not a readable spreadsheet.
      }
    }

    const text = await blob.text();
    if (!text.includes("\u0000")) {
      return { kind: "text", text };
    }
  }

  throw new Error(
    `In-app preview is not supported for this file type (${mimeType || "unknown"}).`,
  );
}

function revokeContentObjectUrl(content: ViewerContent | null): void {
  if (content && content.kind === "image") {
    URL.revokeObjectURL(content.objectUrl);
  }
}

export function MaterialViewerDialog({
  contentPath,
  title,
  autoOpen = false,
  onAutoOpened,
}: MaterialViewerDialogProps): ReactElement {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const [open, setOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [content, setContent] = useState<ViewerContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogPaperRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const autoOpenedRef = useRef(false);

  const handlePdfError = useCallback((message: string) => {
    setError(message);
  }, []);

  useEffect(() => {
    return () => {
      revokeContentObjectUrl(content);
    };
  }, [content]);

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

  const htmlSrcDoc = useMemo(() => {
    if (content?.kind !== "html") return null;
    return buildViewerHtmlDocument(content.rawHtml, title, zoom);
  }, [content, title, zoom]);

  const handleOpen = async (): Promise<void> => {
    setOpen(true);
    setLoading(true);
    setError(null);
    setContent((current) => {
      revokeContentObjectUrl(current);
      return null;
    });
    try {
      const blob = await fetchApiBlob(contentPath);
      const resolved = await resolveViewerContent(blob);
      setContent(resolved);
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "The file could not be opened."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!autoOpen || autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    const timer = window.setTimeout(() => {
      void handleOpen();
      onAutoOpened?.();
    }, 0);
    return () => window.clearTimeout(timer);
    // Only trigger auto-open once when autoOpen becomes true.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen]);

  const handleClose = (): void => {
    if (typeof document !== "undefined" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setOpen(false);
    setIsFullScreen(false);
    setZoom(1);
    setError(null);
    setContent((current) => {
      revokeContentObjectUrl(current);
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

  const effectiveFullScreen = isFullScreen || isMobile;
  const fullScreenLabel = isFullScreen ? "Exit full screen" : "Full screen";

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<Visibility />}
        onClick={() => void handleOpen()}
        sx={{ whiteSpace: "nowrap" }}
      >
        Open file
      </Button>
      <Dialog
        open={open}
        onClose={handleClose}
        fullScreen={effectiveFullScreen}
        fullWidth={!effectiveFullScreen}
        maxWidth="lg"
        slotProps={{
          paper: {
            ref: dialogPaperRef,
            sx: effectiveFullScreen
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
            px: { xs: 1.5, sm: 3 },
            py: { xs: 1, sm: 2 },
          }}
        >
          <Typography
            variant={isMobile ? "subtitle1" : "h6"}
            component="h2"
            noWrap
            sx={{ minWidth: 0, flex: 1, fontWeight: 600 }}
          >
            {title}
          </Typography>
          <Stack direction="row" alignItems="center" spacing={0.5} sx={{ flexShrink: 0 }}>
            <Tooltip title="Zoom out">
              <span>
                <IconButton
                  aria-label="Zoom out"
                  onClick={handleZoomOut}
                  disabled={loading || !content || zoom <= MIN_ZOOM}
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
                  disabled={loading || !content || zoom >= MAX_ZOOM}
                  size="small"
                >
                  <ZoomIn />
                </IconButton>
              </span>
            </Tooltip>
            {!isMobile && (
              <Tooltip title={fullScreenLabel}>
                <IconButton
                  aria-label={fullScreenLabel}
                  onClick={() => void handleToggleFullScreen()}
                  size="small"
                >
                  {isFullScreen ? <FullscreenExit /> : <Fullscreen />}
                </IconButton>
              </Tooltip>
            )}
            {isMobile && (
              <Tooltip title="Close">
                <IconButton aria-label="Close" onClick={handleClose} size="small">
                  <Close />
                </IconButton>
              </Tooltip>
            )}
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
            height: effectiveFullScreen ? "auto" : { xs: "75dvh", md: "78dvh" },
            flex: effectiveFullScreen ? 1 : undefined,
            p: 0,
            bgcolor: "grey.100",
          }}
        >
          {loading && (
            <Box sx={{ flex: 1, height: "100%", display: "grid", placeItems: "center" }}>
              <CircularProgress aria-label="Loading file" />
            </Box>
          )}
          {error && (
            <Alert
              severity="error"
              sx={{ m: 2 }}
              action={
                <Button color="inherit" size="small" onClick={() => void handleOpen()}>
                  Retry
                </Button>
              }
            >
              {error}
            </Alert>
          )}
          {content && !loading && !error && content.kind === "pdf" && (
            <PdfCanvasViewer
              data={content.data}
              zoom={zoom}
              title={title}
              onError={handlePdfError}
            />
          )}
          {content && !loading && !error && content.kind === "image" && (
            <Box
              ref={scrollContainerRef}
              sx={{
                position: "absolute",
                inset: 0,
                overflow: "auto",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-x pan-y",
                display: "flex",
                alignItems: zoom > 1 ? "flex-start" : "center",
                justifyContent: zoom > 1 ? "flex-start" : "center",
                p: { xs: 1, sm: 2 },
              }}
            >
              <Box
                component="img"
                src={content.objectUrl}
                alt={title}
                onError={() => setError("This image could not be rendered.")}
                sx={{
                  display: "block",
                  maxWidth: zoom <= 1 ? "100%" : "none",
                  maxHeight: zoom <= 1 ? "100%" : "none",
                  width: zoom === 1 ? "auto" : `${zoom * 100}%`,
                  height: "auto",
                  objectFit: "contain",
                  bgcolor: "common.white",
                  boxShadow: 1,
                }}
              />
            </Box>
          )}
          {content && !loading && !error && content.kind === "text" && (
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                overflow: "auto",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-x pan-y",
                p: { xs: 1.5, sm: 3 },
              }}
            >
              <Box
                component="pre"
                sx={{
                  m: "0 auto",
                  maxWidth: 900,
                  minHeight: "100%",
                  p: { xs: 2, sm: 4 },
                  bgcolor: "common.white",
                  color: "text.primary",
                  borderRadius: 1,
                  boxShadow: 1,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                  fontSize: `${(0.9375 * zoom).toFixed(3)}rem`,
                  lineHeight: 1.65,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {content.text || "(Empty document)"}
              </Box>
            </Box>
          )}
          {content && !loading && !error && content.kind === "html" && htmlSrcDoc && (
            <Box
              component="iframe"
              title={title}
              srcDoc={htmlSrcDoc}
              sandbox=""
              sx={{
                position: "absolute",
                inset: 0,
                display: "block",
                width: "100%",
                height: "100%",
                border: 0,
                bgcolor: "grey.100",
              }}
            />
          )}
        </DialogContent>
        {!isMobile && (
          <DialogActions>
            <Button onClick={handleClose}>Close</Button>
          </DialogActions>
        )}
      </Dialog>
    </>
  );
}
