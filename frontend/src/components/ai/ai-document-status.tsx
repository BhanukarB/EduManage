"use client";

import type { ReactElement } from "react";
import { Chip, CircularProgress, Stack, Typography } from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import ErrorOutline from "@mui/icons-material/ErrorOutline";
import HourglassEmptyOutlined from "@mui/icons-material/HourglassEmptyOutlined";
import BlockOutlined from "@mui/icons-material/BlockOutlined";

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

export function AiDocumentStatus({
  state,
  subtitle,
  size = "small",
}: {
  state: DocumentProcessingUiState;
  subtitle?: string;
  size?: "small" | "medium";
}): ReactElement {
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
            label="Processing"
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
    <Stack spacing={0.25} alignItems="flex-start">
      {renderChip()}
      {subtitle && (
        <Typography variant="caption" color="text.secondary">
          {subtitle}
        </Typography>
      )}
    </Stack>
  );
}
