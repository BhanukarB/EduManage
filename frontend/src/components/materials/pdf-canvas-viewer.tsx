"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Box, Chip, CircularProgress, Stack, Typography, useMediaQuery, useTheme } from "@mui/material";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";

interface PdfCanvasViewerProps {
  data: ArrayBuffer;
  zoom: number;
  title: string;
  onError?: (message: string) => void;
}

interface PageDimensions {
  width: number;
  height: number;
}

const MAX_BASE_WIDTH_PX = 920;
const MIN_CONTAINER_WIDTH_PX = 240;
const MAX_DPR = 2.5;

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  rootEl: HTMLDivElement | null;
  onVisible?: (pageNumber: number, ratio: number) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  rootEl,
  onVisible,
}: PdfPageCanvasProps): ReactElement {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= 2);
  const [dimensions, setDimensions] = useState<PageDimensions | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const renderObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
          }
        }
      },
      { root: rootEl, rootMargin: "450px 0px" },
    );

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          onVisible?.(pageNumber, entry.intersectionRatio);
        }
      },
      { root: rootEl, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );

    renderObserver.observe(wrapper);
    visibilityObserver.observe(wrapper);

    return () => {
      renderObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, [pageNumber, rootEl, onVisible]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let pageProxy: PDFPageProxy | null = null;

    async function loadAndRender(): Promise<void> {
      try {
        pageProxy = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = pageProxy.getViewport({ scale: 1 });
        const scale = targetWidth / baseViewport.width;
        const viewport = pageProxy.getViewport({ scale });

        setDimensions({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height),
        });

        if (!isNearViewport) return;

        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) return;

        const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = pageProxy.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });

        await renderTask.promise;
        if (!cancelled) {
          setRendered(true);
        }
      } catch (err: unknown) {
        if (
          typeof err === "object" &&
          err !== null &&
          "name" in err &&
          err.name === "RenderingCancelledException"
        ) {
          return;
        }
      }
    }

    void loadAndRender();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
      pageProxy?.cleanup();
    };
  }, [pdfDoc, pageNumber, targetWidth, isNearViewport]);

  const widthPx = dimensions ? dimensions.width : Math.floor(targetWidth);
  const heightPx = dimensions ? dimensions.height : Math.floor(targetWidth * 1.414);

  return (
    <Box
      ref={wrapperRef}
      data-pdf-page={pageNumber}
      sx={{
        position: "relative",
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        flexShrink: 0,
        bgcolor: "common.white",
        borderRadius: "4px",
        boxShadow: "0 1px 4px rgba(0, 0, 0, 0.14)",
        overflow: "hidden",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Page ${pageNumber}`}
        style={{ display: "block" }}
      />
      {!rendered && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            bgcolor: "common.white",
          }}
        >
          <CircularProgress size={24} aria-label={`Loading page ${pageNumber}`} />
        </Box>
      )}
    </Box>
  );
}

export function PdfCanvasViewer({
  data,
  zoom,
  title,
  onError,
}: PdfCanvasViewerProps): ReactElement {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollRootEl, setScrollRootEl] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [loadingDoc, setLoadingDoc] = useState<boolean>(true);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const visibilityMapRef = useRef<Map<number, number>>(new Map());
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const setContainerRef = (node: HTMLDivElement | null): void => {
    scrollContainerRef.current = node;
    setScrollRootEl(node);
  };

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const updateWidth = (): void => {
      setContainerWidth(container.clientWidth);
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void>; promise: Promise<PDFDocumentProxy> } | null =
      null;

    visibilityMapRef.current.clear();

    async function loadDocument(): Promise<void> {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        // Copy bytes because pdf.js transfers the underlying buffer to its worker.
        const copiedBytes = new Uint8Array(data).slice();
        const task = pdfjs.getDocument({ data: copiedBytes });
        loadingTask = task;

        const doc = await task.promise;
        if (cancelled) {
          await task.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
      } catch (err: unknown) {
        if (!cancelled) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : "This PDF document could not be rendered.";
          onErrorRef.current?.(message);
        }
      } finally {
        if (!cancelled) {
          setLoadingDoc(false);
        }
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [data]);

  const handlePageVisibility = useCallback((pageNumber: number, ratio: number): void => {
    visibilityMapRef.current.set(pageNumber, ratio);
    let bestPage = 1;
    let bestRatio = -1;
    for (const [page, pageRatio] of visibilityMapRef.current.entries()) {
      if (pageRatio > bestRatio) {
        bestRatio = pageRatio;
        bestPage = page;
      }
    }
    if (bestRatio > 0) {
      setCurrentPage(bestPage);
    }
  }, []);

  const horizontalPadding = isMobile ? 16 : 48;
  const availableWidth = Math.max(
    MIN_CONTAINER_WIDTH_PX,
    (containerWidth || 640) - horizontalPadding,
  );
  const basePageWidth = Math.min(availableWidth, MAX_BASE_WIDTH_PX);
  const targetPageWidth = Math.max(160, Math.round(basePageWidth * zoom));

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (zoom > 1 && container.scrollWidth > container.clientWidth) {
      container.scrollLeft = (container.scrollWidth - container.clientWidth) / 2;
    } else {
      container.scrollLeft = 0;
    }
  }, [zoom]);

  return (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        bgcolor: "grey.200",
      }}
    >
      <Box
        ref={setContainerRef}
        role="region"
        aria-label={`${title} PDF pages`}
        sx={{
          flex: 1,
          overflow: "auto",
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-x pan-y",
          px: isMobile ? 1 : 3,
          py: isMobile ? 1.5 : 2.5,
        }}
      >
        {loadingDoc && (
          <Box sx={{ height: "100%", display: "grid", placeItems: "center" }}>
            <Stack alignItems="center" spacing={1.5}>
              <CircularProgress size={32} aria-label="Rendering PDF" />
              <Typography variant="body2" color="text.secondary">
                Preparing PDF pages…
              </Typography>
            </Stack>
          </Box>
        )}

        {!loadingDoc && pdfDoc && numPages > 0 && (
          <Stack
            spacing={isMobile ? 1.5 : 2.5}
            alignItems={targetPageWidth > availableWidth ? "flex-start" : "center"}
            sx={{ minWidth: "100%" }}
          >
            {Array.from({ length: numPages }, (_, index) => (
              <PdfPageCanvas
                key={`${numPages}-${index + 1}`}
                pdfDoc={pdfDoc}
                pageNumber={index + 1}
                targetWidth={targetPageWidth}
                rootEl={scrollRootEl}
                onVisible={handlePageVisibility}
              />
            ))}
          </Stack>
        )}
      </Box>

      {!loadingDoc && numPages > 0 && (
        <Box
          sx={{
            position: "absolute",
            bottom: 12,
            left: "50%",
            transform: "translateX(-50%)",
            pointerEvents: "none",
            zIndex: 2,
          }}
        >
          <Chip
            size="small"
            label={`Page ${currentPage} of ${numPages}`}
            sx={{
              bgcolor: "rgba(17, 24, 39, 0.78)",
              color: "common.white",
              fontWeight: 600,
              backdropFilter: "blur(6px)",
            }}
          />
        </Box>
      )}
    </Box>
  );
}
