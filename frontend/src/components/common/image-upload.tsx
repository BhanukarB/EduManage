"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactElement, type ReactNode } from "react";
import { Alert, Avatar, Box, Button, LinearProgress, Stack, Typography } from "@mui/material";
import CloudUploadOutlined from "@mui/icons-material/CloudUploadOutlined";
import DeleteOutlineOutlined from "@mui/icons-material/DeleteOutlineOutlined";
import RefreshOutlined from "@mui/icons-material/RefreshOutlined";
import {
  refreshImageDownloadUrl,
  uploadImageToS3,
  validateImageFile,
  type StorageEntityType,
} from "@/lib/s3-upload";

export interface ImageUploadProps {
  label: string;
  entityType: StorageEntityType;
  entityId?: string;
  value?: string | null;
  imageUrl?: string | null;
  fallbackIcon?: ReactNode;
  fallbackText?: string;
  disabled?: boolean;
  onChange: (objectKey: string | null, previewUrl?: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
}

export function ImageUpload({
  label,
  entityType,
  entityId,
  value,
  imageUrl,
  fallbackIcon,
  fallbackText,
  disabled = false,
  onChange,
  onUploadingChange,
}: ImageUploadProps): ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const propKey = `${imageUrl ?? ""}\0${value ?? ""}`;
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [override, setOverride] = useState<{ key: string; url: string | null; refreshed: boolean } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);

  const activeOverride = override?.key === propKey ? override : null;
  const resolvedUrl = activeOverride ? activeOverride.url : (imageUrl ?? null);
  const refreshedOnce = activeOverride?.refreshed ?? false;

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const displayUrl = localPreview ?? resolvedUrl ?? undefined;

  async function startUpload(file: File): Promise<void> {
    const validationError = validateImageFile(file);
    if (validationError) {
      setError(validationError);
      setFailedFile(null);
      return;
    }

    const preview = URL.createObjectURL(file);
    setLocalPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return preview;
    });
    setError(null);
    setFailedFile(null);
    setProgress(0);
    setUploading(true);
    onUploadingChange?.(true);

    try {
      const objectKey = await uploadImageToS3({
        file,
        entityType,
        entityId,
        onProgress: setProgress,
      });
      setOverride({ key: propKey, url: preview, refreshed: false });
      onChange(objectKey, preview);
    } catch (reason) {
      setFailedFile(file);
      setError(reason instanceof Error ? reason.message : "Could not upload image.");
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void startUpload(file);
  }

  function handleRemove(): void {
    if (localPreview) {
      URL.revokeObjectURL(localPreview);
      setLocalPreview(null);
    }
    setOverride({ key: propKey, url: null, refreshed: false });
    setFailedFile(null);
    setError(null);
    setProgress(0);
    onChange(null, null);
  }

  async function handleImageError(): Promise<void> {
    if (!value || refreshedOnce || localPreview) return;
    setOverride({ key: propKey, url: resolvedUrl, refreshed: true });
    try {
      const freshUrl = await refreshImageDownloadUrl(value);
      setOverride({ key: propKey, url: freshUrl, refreshed: true });
    } catch {
      setOverride({ key: propKey, url: null, refreshed: true });
    }
  }

  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1, fontWeight: 600 }}>
        {label}
      </Typography>
      <Stack direction="row" spacing={2} alignItems="center">
        <Avatar
          src={displayUrl}
          alt={label}
          slotProps={{
            img: {
              onError: () => {
                void handleImageError();
              },
            },
          }}
          sx={{
            width: 56,
            height: 56,
            bgcolor: "primary.main",
            fontSize: "1.1rem",
            flexShrink: 0,
          }}
        >
          {fallbackIcon ?? fallbackText?.charAt(0).toUpperCase() ?? "?"}
        </Avatar>
        <Stack spacing={0.75} sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={handleFileChange}
              disabled={disabled || uploading}
            />
            <Button
              size="small"
              variant="outlined"
              startIcon={<CloudUploadOutlined />}
              disabled={disabled || uploading}
              onClick={() => inputRef.current?.click()}
            >
              {value || displayUrl ? "Replace" : "Upload"}
            </Button>
            {(value || displayUrl) && (
              <Button
                size="small"
                color="error"
                variant="text"
                startIcon={<DeleteOutlineOutlined />}
                disabled={disabled || uploading}
                onClick={handleRemove}
              >
                Remove
              </Button>
            )}
            {failedFile && !uploading && (
              <Button
                size="small"
                color="warning"
                variant="outlined"
                startIcon={<RefreshOutlined />}
                onClick={() => void startUpload(failedFile)}
              >
                Retry
              </Button>
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary">
            JPEG, PNG, or WebP up to 5 MB.
          </Typography>
        </Stack>
      </Stack>
      {uploading && (
        <Box sx={{ mt: 1.25 }}>
          <LinearProgress variant="determinate" value={progress} sx={{ borderRadius: 1 }} />
          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: "block" }}>
            Uploading… {progress}%
          </Typography>
        </Box>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 1.25 }}>
          {error}
        </Alert>
      )}
    </Box>
  );
}
