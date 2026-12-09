"use client";

import { useRef, useState, type ChangeEvent, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import CloudUploadOutlined from "@mui/icons-material/CloudUploadOutlined";
import DeleteOutlineOutlined from "@mui/icons-material/DeleteOutlineOutlined";
import ErrorOutline from "@mui/icons-material/ErrorOutline";
import { extractErrorMessage } from "@/lib/api";
import { uploadImageToS3 } from "@/lib/s3-upload";
import { htmlToPlainText, sanitizeRichHtml } from "@/lib/sanitize-html";
import type {
  CheckOrgPageStubResponse,
  OrgPageAnnouncementItem,
  OrgPageContactDetail,
  OrgPageImageItem,
} from "@/types/domain";

export interface AnnouncementFormItem {
  text: string;
  link: string;
}

export interface UploadedGalleryItem {
  key: string;
  previewUrl: string;
  focalX?: number;
  focalY?: number;
}

export interface FacultyFormItem {
  teacherId: string;
  name: string;
  detail: string;
  image: string | null;
  imagePreview: string | null;
}

export interface AddressFormValues {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export function extractImageUrl(item: OrgPageImageItem): string {
  return typeof item === "string" ? item : item.url;
}

export function extractAnnouncementItem(item: OrgPageAnnouncementItem): AnnouncementFormItem {
  if (typeof item === "string") {
    return { text: item, link: "" };
  }
  return { text: item.text ?? "", link: item.link ?? "" };
}

export function serializeAnnouncements(items: AnnouncementFormItem[]): OrgPageAnnouncementItem[] {
  return items
    .map((item) => ({ text: item.text.trim(), link: item.link.trim() }))
    .filter((item) => item.text.length > 0)
    .map((item) => (item.link ? { text: item.text, link: item.link } : item.text));
}

export function isValidAnnouncementLink(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function isAllowedSocialMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "facebook.com" ||
      host.endsWith(".facebook.com") ||
      host === "fb.com" ||
      host.endsWith(".fb.com") ||
      host === "linkedin.com" ||
      host.endsWith(".linkedin.com") ||
      host === "instagram.com" ||
      host.endsWith(".instagram.com")
    );
  } catch {
    return false;
  }
}

export function toDefaultStub(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function extractContentHtml(contentText: Record<string, unknown> | null | undefined): string {
  if (!contentText) return "";
  if (typeof contentText.html === "string" && contentText.html.trim()) {
    return sanitizeRichHtml(contentText.html);
  }
  if (typeof contentText.body === "string" && contentText.body.trim()) {
    return `<p>${contentText.body
      .trim()
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n+/g, "</p><p>")}</p>`;
  }
  return "";
}

export function buildContentTextPayload(html: string): { html: string; body: string } | null {
  const cleanHtml = sanitizeRichHtml(html).trim();
  const plain = htmlToPlainText(cleanHtml);
  if (!plain) return null;
  return { html: cleanHtml, body: plain };
}

function BannerFocalItem({
  item,
  label,
  disabled,
  onRemove,
  onUpdateFocal,
}: {
  item: UploadedGalleryItem;
  label: string;
  disabled: boolean;
  onRemove: (key: string) => void;
  onUpdateFocal: (key: string, focalX: number, focalY: number) => void;
}): ReactElement {
  const dragStartRef = useRef<{ x: number; y: number; focalX: number; focalY: number } | null>(null);
  const focalX = item.focalX ?? 50;
  const focalY = item.focalY ?? 50;

  return (
    <Box
      sx={{
        position: "relative",
        width: { xs: "100%", sm: 340 },
        height: 120,
        borderRadius: 1.5,
        overflow: "hidden",
        border: "1px solid",
        borderColor: "divider",
        cursor: disabled ? "default" : "grab",
        touchAction: "none",
        userSelect: "none",
        "&:active": { cursor: disabled ? "default" : "grabbing" },
      }}
      onPointerDown={(e) => {
        if (disabled || (e.target as HTMLElement).closest("button")) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStartRef.current = { x: e.clientX, y: e.clientY, focalX, focalY };
      }}
      onPointerMove={(e) => {
        if (!dragStartRef.current || disabled) return;
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        const nextX = Math.min(100, Math.max(0, Math.round(dragStartRef.current.focalX - dx * 0.45)));
        const nextY = Math.min(100, Math.max(0, Math.round(dragStartRef.current.focalY - dy * 0.45)));
        onUpdateFocal(item.key, nextX, nextY);
      }}
      onPointerUp={() => {
        dragStartRef.current = null;
      }}
      onPointerCancel={() => {
        dragStartRef.current = null;
      }}
    >
      <Box
        component="img"
        src={item.previewUrl}
        alt={label}
        draggable={false}
        sx={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: `${focalX}% ${focalY}%`,
          display: "block",
          pointerEvents: "none",
        }}
      />
      <Chip
        size="small"
        label={`Drag to position (${focalX}%, ${focalY}%)`}
        sx={{
          position: "absolute",
          bottom: 6,
          left: 6,
          height: 22,
          fontSize: "0.7rem",
          bgcolor: "rgba(15, 23, 42, 0.72)",
          color: "common.white",
          pointerEvents: "none",
        }}
      />
      {(focalX !== 50 || focalY !== 50) && (
        <Button
          size="small"
          variant="contained"
          onClick={() => onUpdateFocal(item.key, 50, 50)}
          disabled={disabled}
          sx={{
            position: "absolute",
            bottom: 6,
            right: 6,
            minWidth: 0,
            px: 1,
            py: 0.25,
            fontSize: "0.7rem",
            bgcolor: "rgba(15, 23, 42, 0.78)",
          }}
        >
          Reset
        </Button>
      )}
      <IconButton
        size="small"
        aria-label={`Remove ${label}`}
        onClick={() => onRemove(item.key)}
        disabled={disabled}
        sx={{
          position: "absolute",
          top: 4,
          right: 4,
          bgcolor: "background.paper",
          "&:hover": { bgcolor: "background.paper" },
        }}
      >
        <DeleteOutlineOutlined fontSize="small" />
      </IconButton>
    </Box>
  );
}

export function MultiImagePicker({
  label,
  helperText,
  items,
  orgId,
  disabled,
  allowFocalDrag = false,
  onAdd,
  onRemove,
  onUpdateFocal,
  onUploadingChange,
}: {
  label: string;
  helperText: string;
  items: UploadedGalleryItem[];
  orgId: string;
  disabled: boolean;
  allowFocalDrag?: boolean;
  onAdd: (item: UploadedGalleryItem) => void;
  onRemove: (key: string) => void;
  onUpdateFocal?: (key: string, focalX: number, focalY: number) => void;
  onUploadingChange: (uploading: boolean) => void;
}): ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFiles(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setUploadError(null);
    setUploading(true);
    onUploadingChange(true);
    try {
      for (const file of files) {
        const key = await uploadImageToS3({ file, entityType: "org_page", entityId: orgId });
        onAdd({ key, previewUrl: key });
      }
    } catch (reason: unknown) {
      setUploadError(extractErrorMessage(reason, "Could not upload photo."));
    } finally {
      setUploading(false);
      onUploadingChange(false);
    }
  }

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ mb: 1 }}>
        <Box>
          <Typography variant="subtitle2" fontWeight={600}>
            {label}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {helperText}
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          startIcon={uploading ? <CircularProgress size={14} /> : <CloudUploadOutlined />}
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading}
          sx={{ flexShrink: 0 }}
        >
          {uploading ? "Uploading…" : "Upload photos"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={handleFiles}
        />
      </Stack>

      {uploadError && (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          {uploadError}
        </Alert>
      )}

      {items.length > 0 && (
        <Stack direction="row" flexWrap="wrap" gap={1.5} sx={{ mt: 1 }}>
          {items.map((item) =>
            allowFocalDrag && onUpdateFocal ? (
              <BannerFocalItem
                key={item.key}
                item={item}
                label={label}
                disabled={disabled}
                onRemove={onRemove}
                onUpdateFocal={onUpdateFocal}
              />
            ) : (
              <Box
                key={item.key}
                sx={{
                  position: "relative",
                  width: 120,
                  height: 84,
                  borderRadius: 1.5,
                  overflow: "hidden",
                  border: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Box
                  component="img"
                  src={item.previewUrl}
                  alt={label}
                  sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                />
                <IconButton
                  size="small"
                  aria-label={`Remove ${label}`}
                  onClick={() => onRemove(item.key)}
                  disabled={disabled}
                  sx={{
                    position: "absolute",
                    top: 4,
                    right: 4,
                    bgcolor: "background.paper",
                    "&:hover": { bgcolor: "background.paper" },
                  }}
                >
                  <DeleteOutlineOutlined fontSize="small" />
                </IconButton>
              </Box>
            ),
          )}
        </Stack>
      )}
    </Box>
  );
}

export function WebsiteLinkField({
  baseUrl,
  stub,
  stubChecking,
  stubCheck,
  stubCheckError,
  onChange,
}: {
  baseUrl: string;
  stub: string;
  stubChecking: boolean;
  stubCheck: CheckOrgPageStubResponse | null;
  stubCheckError: string | null;
  onChange: (value: string) => void;
}): ReactElement {
  return (
    <TextField
      label="Website Link"
      required
      fullWidth
      value={stub}
      onChange={(e) => onChange(e.target.value)}
      placeholder="cedar_grove_school"
      InputProps={{
        startAdornment: <InputAdornment position="start">{baseUrl}/</InputAdornment>,
        endAdornment: stubChecking ? (
          <InputAdornment position="end">
            <CircularProgress size={16} />
          </InputAdornment>
        ) : stubCheck ? (
          <InputAdornment position="end">
            {stubCheck.available ? (
              <CheckCircleOutline color="success" fontSize="small" />
            ) : (
              <ErrorOutline color="error" fontSize="small" />
            )}
          </InputAdornment>
        ) : undefined,
      }}
      error={Boolean(stubCheck && !stubCheck.available)}
      helperText={
        stubCheckError
          ? stubCheckError
          : stubCheck
            ? stubCheck.available
              ? `Available: ${baseUrl}/${stubCheck.stub}`
              : `${baseUrl}/${stubCheck.stub} is already taken`
            : "Use letters, numbers, underscores (_) or hyphens (-)."
      }
    />
  );
}

export function ContactDetailsFields({
  items,
  allowMultiple = true,
  onChange,
}: {
  items: OrgPageContactDetail[];
  allowMultiple?: boolean;
  onChange: (updater: (prev: OrgPageContactDetail[]) => OrgPageContactDetail[]) => void;
}): ReactElement {
  return (
    <Box>
      {allowMultiple && (
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Contact Details
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddOutlined />}
            onClick={() => onChange((prev) => [...prev, { whatsappContact: "", phoneNumber: "", email: "" }])}
          >
            Add contact
          </Button>
        </Stack>
      )}
      <Stack spacing={2}>
        {items.map((contact, index) => (
          <Stack key={index} direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems="center">
            <TextField
              fullWidth
              size="small"
              label="WhatsApp"
              value={contact.whatsappContact ?? ""}
              onChange={(e) =>
                onChange((prev) =>
                  prev.map((c, i) => (i === index ? { ...c, whatsappContact: e.target.value } : c)),
                )
              }
            />
            <TextField
              fullWidth
              size="small"
              label="Phone number"
              value={contact.phoneNumber ?? ""}
              onChange={(e) =>
                onChange((prev) =>
                  prev.map((c, i) => (i === index ? { ...c, phoneNumber: e.target.value } : c)),
                )
              }
            />
            <TextField
              fullWidth
              size="small"
              label="Email"
              type="email"
              value={contact.email ?? ""}
              onChange={(e) =>
                onChange((prev) =>
                  prev.map((c, i) => (i === index ? { ...c, email: e.target.value } : c)),
                )
              }
            />
            {allowMultiple && items.length > 1 && (
              <IconButton
                aria-label="Remove contact"
                onClick={() => onChange((prev) => prev.filter((_, i) => i !== index))}
              >
                <DeleteOutlineOutlined />
              </IconButton>
            )}
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

export function AddressFields({
  address,
  includePostalAndCountry = true,
  onChange,
}: {
  address: AddressFormValues;
  includePostalAndCountry?: boolean;
  onChange: (updater: (prev: AddressFormValues) => AddressFormValues) => void;
}): ReactElement {
  return (
    <Stack spacing={1.5}>
      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
        <TextField
          fullWidth
          size="small"
          label="Address line"
          value={address.line1}
          onChange={(e) => onChange((prev) => ({ ...prev, line1: e.target.value }))}
        />
        <TextField
          fullWidth
          size="small"
          label="City"
          value={address.city}
          onChange={(e) => onChange((prev) => ({ ...prev, city: e.target.value }))}
        />
        <TextField
          fullWidth
          size="small"
          label="State"
          value={address.state}
          onChange={(e) => onChange((prev) => ({ ...prev, state: e.target.value }))}
        />
      </Stack>
      {includePostalAndCountry && (
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
          <TextField
            fullWidth
            size="small"
            label="Postal code"
            value={address.postalCode}
            onChange={(e) => onChange((prev) => ({ ...prev, postalCode: e.target.value }))}
          />
          <TextField
            fullWidth
            size="small"
            label="Country"
            value={address.country}
            onChange={(e) => onChange((prev) => ({ ...prev, country: e.target.value }))}
          />
        </Stack>
      )}
    </Stack>
  );
}
