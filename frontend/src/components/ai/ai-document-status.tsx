"use client";

import type { ReactElement } from "react";
import { Box, Chip, CircularProgress, LinearProgress, Stack, Typography } from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import ErrorOutline from "@mui/icons-material/ErrorOutline";
import HourglassEmptyOutlined from "@mui/icons-material/HourglassEmptyOutlined";
import BlockOutlined from "@mui/icons-material/BlockOutlined";
import type { IngestionProgress, IngestionStage } from "@/lib/ai-api";

export type DocumentProcessingUiState =
  | "not-processed"
  | "queued"
  | "processing"
  | "ready"
  | "failed"
  | "unsupported";

export function mapProcessingStatusCode(
  code: number | null | undefined,
  unsupported = false,
): DocumentProcessingUiState {
  if (unsupported) return "unsupported";
  if (code === 0) return "queued";
  if (code === 1) return "processing";
  if (code === 2) return "ready";
  if (code === 3) return "failed";
  return "not-processed";
}

const STAGE_LABELS: Record<IngestionStage, string> = {
  queued: "Queued",
  downloading: "Downloading",
  extracting: "Extracting pages",
  transcribing: "Transcribing visuals",
  embedding: "Generating embeddings",
  persisting: "Saving chunks",
  topics: "Identifying topics",
  completed: "Ready",
  failed: "Failed",
};

function formatProgressDetail(progress: IngestionProgress): string {
  const parts: string[] = [];
  if (progress.totalPages && progress.totalPages > 0) {
    parts.push(`${progress.processedPages}/${progress.totalPages} pages`);
  }
  if (progress.generatedChunks > 0) {
    parts.push(`${progress.generatedChunks} chunks`);
  }
  return parts.join(" · ");
}

export function AiDocumentStatus({
  state,
  progress,
  subtitle,
  size = "small",
}: {
  state: DocumentProcessingUiState;
  progress?: IngestionProgress | null;
  subtitle?: string;
  size?: "small" | "medium";
}): ReactElement {
  const stageLabel =
    state === "processing" && progress?.stage
      ? STAGE_LABELS[progress.stage] ?? "Processing"
      : "Processing";
  const progressPercent =
    progress?.totalPages && progress.totalPages > 0
      ? Math.min(100, Math.round((progress.processedPages / progress.totalPages) * 100))
      : null;
  const progressDetail =
    state === "processing" && progress ? formatProgressDetail(progress) : "";

  const renderChip = (): ReactElement => {
    switch (state) {
      case "queued":
        return (
          <Chip
            size={size}
            icon={<HourglassEmptyOutlined />}
            label="Queued"
            color="info"
            variant="outlined"
          />
        );
      case "processing":
        return (
          <Chip
            size={size}
            icon={<CircularProgress size={13} color="inherit" />}
            label={stageLabel}
            color="primary"
            variant="outlined"
          />
        );
      case "ready":
        return (
          <Chip
            size={size}
            icon={<CheckCircleOutline />}
            label="Ready"
            color="success"
            variant="outlined"
          />
        );
      case "failed":
        return (
          <Chip
            size={size}
            icon={<ErrorOutline />}
            label="Failed"
            color="error"
            variant="outlined"
          />
        );
      case "unsupported":
        return (
          <Chip
            size={size}
            icon={<BlockOutlined />}
            label="Unsupported file type"
            color="default"
            variant="outlined"
          />
        );
      case "not-processed":
      default:
        return (
          <Chip
            size={size}
            icon={<AutoAwesomeOutlined />}
            label="Not processed"
            color="default"
            variant="outlined"
          />
        );
    }
  };

  return (
    <Stack spacing={0.5} alignItems={{ xs: "flex-end", sm: "center" }} sx={{ minWidth: state === "processing" ? 140 : undefined }}>
      {renderChip()}
      {state === "processing" && (
        <Box sx={{ width: "100%", maxWidth: 160 }}>
          <LinearProgress
            variant={progressPercent !== null ? "determinate" : "indeterminate"}
            value={progressPercent ?? undefined}
            sx={{ height: 4, borderRadius: 2 }}
          />
          {progressDetail && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
              {progressDetail}
            </Typography>
          )}
        </Box>
      )}
      {subtitle && (
        <Typography variant="caption" color="text.secondary">
          {subtitle}
        </Typography>
      )}
    </Stack>
  );
}
