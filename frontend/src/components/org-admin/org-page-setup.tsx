"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import CloudUploadOutlined from "@mui/icons-material/CloudUploadOutlined";
import DeleteOutlineOutlined from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import ErrorOutline from "@mui/icons-material/ErrorOutline";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import { ImageUpload } from "@/components/common/image-upload";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { RichTextEditor } from "@/components/common/rich-text-editor";
import { PublicOrgPage } from "@/components/pages/public-org-page";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { htmlToPlainText, sanitizeRichHtml } from "@/lib/sanitize-html";
import { uploadImageToS3 } from "@/lib/s3-upload";
import { SITE_URL } from "@/lib/seo";
import type {
  Branch,
  CheckOrgPageStubResponse,
  OrgPage,
  OrgPageAnnouncementItem,
  OrgPageContactDetail,
  OrgPageFaculty,
  OrgPageImageItem,
  Organisation,
  Staff,
} from "@/types/domain";

interface AnnouncementFormItem {
  text: string;
  link: string;
}

function extractImageUrl(item: OrgPageImageItem): string {
  return typeof item === "string" ? item : item.url;
}

function extractAnnouncementItem(item: OrgPageAnnouncementItem): AnnouncementFormItem {
  if (typeof item === "string") {
    return { text: item, link: "" };
  }
  return { text: item.text ?? "", link: item.link ?? "" };
}

function serializeAnnouncements(items: AnnouncementFormItem[]): OrgPageAnnouncementItem[] {
  return items
    .map((item) => ({ text: item.text.trim(), link: item.link.trim() }))
    .filter((item) => item.text.length > 0)
    .map((item) => (item.link ? { text: item.text, link: item.link } : item.text));
}

function isValidAnnouncementLink(raw: string): boolean {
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

function isAllowedSocialMediaUrl(raw: string): boolean {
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

interface UploadedGalleryItem {
  key: string;
  previewUrl: string;
  focalX?: number;
  focalY?: number;
}

interface FacultyFormItem {
  teacherId: string;
  name: string;
  detail: string;
  image: string | null;
  imagePreview: string | null;
}

interface AddressFormValues {
  line1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

function toDefaultStub(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function extractContentHtml(contentText: Record<string, unknown> | null | undefined): string {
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

function buildContentTextPayload(html: string): { html: string; body: string } | null {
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

function MultiImagePicker({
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
        const previewUrl = URL.createObjectURL(file);
        onAdd({ key, previewUrl });
      }
    } catch (reason: unknown) {
      setUploadError(extractErrorMessage(reason, "Could not upload image."));
    } finally {
      setUploading(false);
      onUploadingChange(false);
    }
  }

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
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
        >
          {uploading ? "Uploading…" : "Upload images"}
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

export function OrgPageSetup({ orgId }: { orgId: string }): ReactElement {
  const [baseUrl, setBaseUrl] = useState(SITE_URL);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [existingPage, setExistingPage] = useState<OrgPage | null>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);

  const [stub, setStub] = useState("");
  const [stubTouched, setStubTouched] = useState(false);
  const [stubChecking, setStubChecking] = useState(false);
  const [stubCheck, setStubCheck] = useState<CheckOrgPageStubResponse | null>(null);
  const [stubCheckError, setStubCheckError] = useState<string | null>(null);

  const [bannerImages, setBannerImages] = useState<UploadedGalleryItem[]>([]);
  const [albumImages, setAlbumImages] = useState<UploadedGalleryItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementFormItem[]>([{ text: "", link: "" }]);
  const [contactDetails, setContactDetails] = useState<OrgPageContactDetail[]>([
    { whatsappContact: "", phoneNumber: "", email: "" },
  ]);
  const [socialMedia, setSocialMedia] = useState<string[]>([""]);
  const [contentBody, setContentBody] = useState("");
  const [facultyList, setFacultyList] = useState<FacultyFormItem[]>([]);
  const [googleLocation, setGoogleLocation] = useState("");
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [address, setAddress] = useState<AddressFormValues>({
    line1: "",
    city: "",
    state: "",
    postalCode: "",
    country: "",
  });

  const initialEditPayloadRef = useRef<Record<string, unknown> | null>(null);
  const [activeUploads, setActiveUploads] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SITE_URL && typeof window !== "undefined") {
      setBaseUrl(window.location.origin.replace(/\/+$/, ""));
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      setLoading(true);
      setLoadError(null);
      try {
        const [orgData, branchData, staffData] = await Promise.all([
          api<Organisation>("organisations/current"),
          readApi<Branch[]>("organisations/branches", 30_000).catch(() => [] as Branch[]),
          readApi<Staff[]>("organisations/staff", 30_000).catch(() => [] as Staff[]),
        ]);
        if (!active) return;
        setOrganisation(orgData);
        setBranches(branchData);
        setStaff(staffData);
        if (!stubTouched && orgData.name) {
          setStub(toDefaultStub(orgData.name));
        }

        try {
          const page = await api<OrgPage>("organisations/org-page");
          if (active) setExistingPage(page);
        } catch (pageErr: unknown) {
          const msg = extractErrorMessage(pageErr, "");
          if (!msg.toLowerCase().includes("not found")) {
            if (active) setLoadError(msg || "Could not load organisation page.");
          }
        }
      } catch (reason: unknown) {
        if (active) setLoadError(extractErrorMessage(reason, "Could not load organisation details."));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  useEffect(() => {
    if (existingPage && !editing) return;
    const trimmed = stub.trim();
    if (!trimmed) {
      setStubCheck(null);
      setStubCheckError(null);
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      setStubChecking(true);
      setStubCheckError(null);
      void api<CheckOrgPageStubResponse>(
        `organisations/org-page/check-stub?stub=${encodeURIComponent(trimmed)}`,
      )
        .then((res) => {
          if (active) setStubCheck(res);
        })
        .catch((reason: unknown) => {
          if (active) setStubCheckError(extractErrorMessage(reason, "Could not verify stub."));
        })
        .finally(() => {
          if (active) setStubChecking(false);
        });
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [stub, existingPage, editing]);

  function startEditing(page: OrgPage): void {
    const addr = (page.address ?? {}) as Record<string, unknown>;
    setStub(page.stub);
    setStubTouched(true);
    setStubCheck(null);
    setStubCheckError(null);
    setBannerImages(
      page.bannerImages.map((item) => {
        const url = extractImageUrl(item);
        const focalX = typeof item === "object" && typeof item.focalX === "number" ? item.focalX : 50;
        const focalY = typeof item === "object" && typeof item.focalY === "number" ? item.focalY : 50;
        return { key: url, previewUrl: url, focalX, focalY };
      }),
    );
    setAlbumImages(page.albumImages.map((item) => {
      const url = extractImageUrl(item);
      return { key: url, previewUrl: url };
    }));
    const parsedAnnouncements = page.announcements
      .map(extractAnnouncementItem)
      .filter((item) => item.text.trim().length > 0);
    setAnnouncements(parsedAnnouncements.length ? parsedAnnouncements : []);
    setContactDetails(
      page.contactDetails.length
        ? page.contactDetails.map((c) => ({
            whatsappContact: c.whatsappContact ?? "",
            phoneNumber: c.phoneNumber ?? "",
            email: c.email ?? "",
          }))
        : [{ whatsappContact: "", phoneNumber: "", email: "" }],
    );
    setSocialMedia(page.socialMedia.length ? page.socialMedia : [""]);
    const initialHtml = extractContentHtml(page.contentText);
    setContentBody(initialHtml);
    setFacultyList(
      page.featuringFaculty.map((f) => ({
        teacherId: f.teacherId,
        name: f.name,
        detail: f.detail ?? "",
        image: f.image ?? null,
        imagePreview: f.image ?? null,
      })),
    );
    setGoogleLocation(page.googleLocation ?? "");
    setSelectedBranchIds(page.branches.map((b) => b.branchId));
    setAddress({
      line1: typeof addr.line1 === "string" ? addr.line1 : "",
      city: typeof addr.city === "string" ? addr.city : "",
      state: typeof addr.state === "string" ? addr.state : "",
      postalCode: typeof addr.postalCode === "string" ? addr.postalCode : "",
      country: typeof addr.country === "string" ? addr.country : "",
    });
    const cleanedInitAddress: Record<string, string> = {};
    for (const key of ["line1", "city", "state", "postalCode", "country"] as const) {
      const val = addr[key];
      if (typeof val === "string" && val.trim()) cleanedInitAddress[key] = val.trim();
    }
    initialEditPayloadRef.current = {
      stub: page.stub,
      bannerImages: page.bannerImages.map((item) => {
        if (typeof item === "string") return item;
        const fx = typeof item.focalX === "number" ? item.focalX : 50;
        const fy = typeof item.focalY === "number" ? item.focalY : 50;
        return fx === 50 && fy === 50 ? item.url : { url: item.url, focalX: fx, focalY: fy };
      }),
      albumImages: page.albumImages.map(extractImageUrl),
      announcements: serializeAnnouncements(page.announcements.map(extractAnnouncementItem)),
      contactDetails: page.contactDetails
        .map((c) => ({
          ...(c.whatsappContact?.trim() ? { whatsappContact: c.whatsappContact.trim() } : {}),
          ...(c.phoneNumber?.trim() ? { phoneNumber: c.phoneNumber.trim() } : {}),
          ...(c.email?.trim() ? { email: c.email.trim() } : {}),
        }))
        .filter((c) => Object.keys(c).length > 0),
      socialMedia: page.socialMedia.map((s) => s.trim()).filter(Boolean),
      contentText: buildContentTextPayload(initialHtml),
      featuringFaculty: page.featuringFaculty.map((f) => ({
        teacherId: f.teacherId,
        name: f.name.trim(),
        ...(f.detail?.trim() ? { detail: f.detail.trim() } : {}),
        ...(f.image ? { image: f.image } : {}),
      })),
      googleLocation: page.googleLocation?.trim() || null,
      branches: page.branches.map((b) => ({
        branchId: b.branchId,
        ...(b.address ? { address: b.address } : {}),
      })),
      address: Object.keys(cleanedInitAddress).length > 0 ? cleanedInitAddress : null,
    };
    setSubmitError(null);
    setEditing(true);
  }

  function handleUploadingChange(delta: boolean): void {
    setActiveUploads((count) => Math.max(0, count + (delta ? 1 : -1)));
  }

  function toggleBranch(branchId: string): void {
    setSelectedBranchIds((prev) =>
      prev.includes(branchId) ? prev.filter((id) => id !== branchId) : [...prev, branchId],
    );
  }

  async function handleSubmit(): Promise<void> {
    setSubmitError(null);
    const trimmedStub = stub.trim();
    if (!trimmedStub) {
      setSubmitError("Please enter a unique URL stub for your organisation page.");
      return;
    }
    if (stubCheck && !stubCheck.available) {
      setSubmitError("That stub URL is already in use. Please choose another.");
      return;
    }

    const invalidAnnouncementLink = announcements.find(
      (a) => a.text.trim() && a.link.trim() && !isValidAnnouncementLink(a.link),
    );
    if (invalidAnnouncementLink) {
      setSubmitError("Announcement links must start with https://, http://, or /.");
      return;
    }

    const cleanedAnnouncements = serializeAnnouncements(announcements);
    const cleanedContacts = contactDetails
      .map((c) => ({
        ...(c.whatsappContact?.trim() ? { whatsappContact: c.whatsappContact.trim() } : {}),
        ...(c.phoneNumber?.trim() ? { phoneNumber: c.phoneNumber.trim() } : {}),
        ...(c.email?.trim() ? { email: c.email.trim() } : {}),
      }))
      .filter((c) => Object.keys(c).length > 0);
    const invalidSocial = socialMedia.find((s) => s.trim() && !isAllowedSocialMediaUrl(s));
    if (invalidSocial) {
      setSubmitError("Only Facebook, LinkedIn, and Instagram links are allowed in Social Media Links.");
      return;
    }
    const cleanedSocial = socialMedia.map((s) => s.trim()).filter(Boolean);
    const cleanedFaculty: OrgPageFaculty[] = facultyList
      .filter((f) => f.teacherId && f.name.trim())
      .map((f) => ({
        teacherId: f.teacherId,
        name: f.name.trim(),
        ...(f.detail.trim() ? { detail: f.detail.trim() } : {}),
        ...(f.image ? { image: f.image } : {}),
      }));
    const selectedBranchesPayload = branches
      .filter((b) => selectedBranchIds.includes(b.id))
      .map((b) => ({
        branchId: b.id,
        ...(b.address ? { address: b.address } : {}),
      }));

    const cleanedAddress: Record<string, string> = {};
    for (const [k, v] of Object.entries(address)) {
      if (v.trim()) cleanedAddress[k] = v.trim();
    }

    const fullPayload: Record<string, unknown> = {
      stub: trimmedStub,
      bannerImages: bannerImages.map((b) => {
        const fx = b.focalX ?? 50;
        const fy = b.focalY ?? 50;
        return fx === 50 && fy === 50 ? b.key : { url: b.key, focalX: fx, focalY: fy };
      }),
      albumImages: albumImages.map((a) => a.key),
      announcements: cleanedAnnouncements,
      contactDetails: cleanedContacts,
      socialMedia: cleanedSocial,
      contentText: buildContentTextPayload(contentBody),
      featuringFaculty: cleanedFaculty,
      googleLocation: googleLocation.trim() || null,
      branches: selectedBranchesPayload,
      address: Object.keys(cleanedAddress).length > 0 ? cleanedAddress : null,
    };

    let requestBody: Record<string, unknown> = fullPayload;
    if (editing && initialEditPayloadRef.current) {
      const diffPayload: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(fullPayload)) {
        if (JSON.stringify(value) !== JSON.stringify(initialEditPayloadRef.current[key])) {
          diffPayload[key] = value;
        }
      }
      if (Object.keys(diffPayload).length === 0) {
        setEditing(false);
        setNotice("No changes to save.");
        return;
      }
      requestBody = diffPayload;
    }

    setSaving(true);
    try {
      const saved = await api<OrgPage>(
        editing ? "organisations/org-page/update" : "organisations/org-page/create",
        {
          method: editing ? "PUT" : "POST",
          body: JSON.stringify(requestBody),
        },
      );
      setExistingPage(saved);
      setEditing(false);
      initialEditPayloadRef.current = null;
      setNotice(editing ? "Organisation page updated." : "Organisation page created.");
    } catch (reason: unknown) {
      setSubmitError(
        extractErrorMessage(
          reason,
          editing ? "Could not update organisation page." : "Could not create organisation page.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <PanelLoading />;
  }

  if (loadError) {
    return (
      <Stack spacing={3}>
        <PageHeader title="Organisation Page" subtitle={organisation?.name ?? "Public page setup"} />
        <Alert severity="error">{loadError}</Alert>
      </Stack>
    );
  }

  if (existingPage && !editing) {
    return (
      <Stack spacing={3}>
        <PageHeader
          title="Organisation Page"
          subtitle={`Public URL: ${baseUrl}/${existingPage.stub}`}
          action={
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Chip
                icon={<PublicOutlined />}
                label={`${baseUrl}/${existingPage.stub}`}
                color="primary"
                variant="outlined"
              />
              <Button
                variant="contained"
                startIcon={<EditOutlined />}
                onClick={() => startEditing(existingPage)}
              >
                Edit Organisation Page
              </Button>
            </Stack>
          }
        />

        <Box
          sx={{
            border: "1px solid",
            borderColor: "divider",
            borderRadius: 2,
            overflow: "hidden",
            bgcolor: "#FFFFFF",
          }}
        >
          <PublicOrgPage page={existingPage} embedded />
        </Box>

        <Snackbar
          open={Boolean(notice)}
          autoHideDuration={4000}
          onClose={() => setNotice("")}
          message={notice}
        />
      </Stack>
    );
  }

  return (
    <Stack spacing={3}>
      <PageHeader
        title={editing ? "Edit Organisation Page" : "Create Organisation Page"}
        subtitle={`Set up your public ${baseUrl}/<stub> page. Only one active page is allowed per organisation.`}
        action={
          editing ? (
            <Button variant="outlined" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
          ) : undefined
        }
      />

      {submitError && <Alert severity="error">{submitError}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2.5, md: 3 } }}>
        <Stack spacing={3}>
          <Box>
            <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>
              Page URL Stub
            </Typography>
            <TextField
              label="Organisation URL stub"
              required
              fullWidth
              value={stub}
              onChange={(e) => {
                setStubTouched(true);
                setStub(e.target.value);
              }}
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
          </Box>

          <Divider />

          <MultiImagePicker
            label="Banner Images"
            helperText="Uploaded to public S3 bucket. Drag each image to choose which portion appears in the banner."
            items={bannerImages}
            orgId={orgId}
            disabled={saving}
            allowFocalDrag
            onAdd={(item) => setBannerImages((prev) => [...prev, { ...item, focalX: 50, focalY: 50 }])}
            onRemove={(key) => setBannerImages((prev) => prev.filter((item) => item.key !== key))}
            onUpdateFocal={(key, focalX, focalY) =>
              setBannerImages((prev) =>
                prev.map((item) => (item.key === key ? { ...item, focalX, focalY } : item)),
              )
            }
            onUploadingChange={handleUploadingChange}
          />

          <Divider />

          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle1" fontWeight={700}>
                Announcements
              </Typography>
              <Button
                size="small"
                startIcon={<AddOutlined />}
                onClick={() => setAnnouncements((prev) => [...prev, { text: "", link: "" }])}
              >
                Add announcement
              </Button>
            </Stack>
            {announcements.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No announcements added. Click &ldquo;Add announcement&rdquo; to publish one.
              </Typography>
            ) : (
              <Stack spacing={1.5}>
                {announcements.map((item, index) => {
                  const linkInvalid = Boolean(item.link.trim() && !isValidAnnouncementLink(item.link));
                  return (
                    <Stack key={index} direction={{ xs: "column", md: "row" }} spacing={1} alignItems={{ xs: "stretch", md: "flex-start" }}>
                      <TextField
                        fullWidth
                        size="small"
                        label={`Announcement ${index + 1}`}
                        value={item.text}
                        onChange={(e) =>
                          setAnnouncements((prev) =>
                            prev.map((val, i) => (i === index ? { ...val, text: e.target.value } : val)),
                          )
                        }
                      />
                      <TextField
                        fullWidth
                        size="small"
                        label="Link URL (optional)"
                        placeholder="https://example.com/admissions"
                        value={item.link}
                        error={linkInvalid}
                        helperText={linkInvalid ? "Must start with https://, http://, or /" : undefined}
                        onChange={(e) =>
                          setAnnouncements((prev) =>
                            prev.map((val, i) => (i === index ? { ...val, link: e.target.value } : val)),
                          )
                        }
                      />
                      <IconButton
                        aria-label={`Delete announcement ${index + 1}`}
                        onClick={() => setAnnouncements((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <DeleteOutlineOutlined />
                      </IconButton>
                    </Stack>
                  );
                })}
              </Stack>
            )}
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>
              About Organisation
            </Typography>
            <RichTextEditor
              label="Organisation details"
              value={contentBody}
              disabled={saving}
              onChange={setContentBody}
              placeholder="Describe your school or coaching institute, mission, programs, and highlights..."
            />
          </Box>

          <Divider />

          <MultiImagePicker
            label="Album Images"
            helperText="Campus, events, or classroom gallery photos."
            items={albumImages}
            orgId={orgId}
            disabled={saving}
            onAdd={(item) => setAlbumImages((prev) => [...prev, item])}
            onRemove={(key) => setAlbumImages((prev) => prev.filter((item) => item.key !== key))}
            onUploadingChange={handleUploadingChange}
          />

          <Divider />

          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle1" fontWeight={700}>
                Contact Details
              </Typography>
              <Button
                size="small"
                startIcon={<AddOutlined />}
                onClick={() =>
                  setContactDetails((prev) => [
                    ...prev,
                    { whatsappContact: "", phoneNumber: "", email: "" },
                  ])
                }
              >
                Add contact
              </Button>
            </Stack>
            <Stack spacing={2}>
              {contactDetails.map((contact, index) => (
                <Stack key={index} direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems="center">
                  <TextField
                    fullWidth
                    size="small"
                    label="WhatsApp"
                    value={contact.whatsappContact ?? ""}
                    onChange={(e) =>
                      setContactDetails((prev) =>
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
                      setContactDetails((prev) =>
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
                      setContactDetails((prev) =>
                        prev.map((c, i) => (i === index ? { ...c, email: e.target.value } : c)),
                      )
                    }
                  />
                  {contactDetails.length > 1 && (
                    <IconButton
                      aria-label="Remove contact"
                      onClick={() => setContactDetails((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <DeleteOutlineOutlined />
                    </IconButton>
                  )}
                </Stack>
              ))}
            </Stack>
          </Box>

          <Divider />

          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={700}>
                  Social Media Links
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Only Facebook, LinkedIn, and Instagram links are supported.
                </Typography>
              </Box>
              <Button
                size="small"
                startIcon={<AddOutlined />}
                onClick={() => setSocialMedia((prev) => [...prev, ""])}
              >
                Add link
              </Button>
            </Stack>
            {socialMedia.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No social media links added.
              </Typography>
            ) : (
              <Stack spacing={1.5}>
                {socialMedia.map((link, index) => {
                  const invalid = Boolean(link.trim() && !isAllowedSocialMediaUrl(link));
                  return (
                    <Stack key={index} direction="row" spacing={1} alignItems="flex-start">
                      <TextField
                        fullWidth
                        size="small"
                        label={`Social media link ${index + 1}`}
                        placeholder="https://facebook.com/... or https://linkedin.com/... or https://instagram.com/..."
                        value={link}
                        error={invalid}
                        helperText={invalid ? "Enter a valid Facebook, LinkedIn, or Instagram URL" : undefined}
                        onChange={(e) =>
                          setSocialMedia((prev) =>
                            prev.map((val, i) => (i === index ? e.target.value : val)),
                          )
                        }
                      />
                      <IconButton
                        aria-label={`Remove social media link ${index + 1}`}
                        onClick={() => setSocialMedia((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <DeleteOutlineOutlined />
                      </IconButton>
                    </Stack>
                  );
                })}
              </Stack>
            )}
          </Box>

          <Divider />

          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="subtitle1" fontWeight={700}>
                Featuring Faculty
              </Typography>
              <Button
                size="small"
                startIcon={<AddOutlined />}
                onClick={() =>
                  setFacultyList((prev) => [
                    ...prev,
                    { teacherId: "", name: "", detail: "", image: null, imagePreview: null },
                  ])
                }
              >
                Add faculty
              </Button>
            </Stack>
            {facultyList.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                Optionally highlight key teachers on your organisation page.
              </Typography>
            ) : (
              <Stack spacing={2}>
                {facultyList.map((faculty, index) => (
                  <Paper key={index} variant="outlined" sx={{ p: 2 }}>
                    <Stack spacing={2}>
                      <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems="center">
                        <TextField
                          select
                          fullWidth
                          size="small"
                          label="Select staff member"
                          value={faculty.teacherId}
                          onChange={(e) => {
                            const selected = staff.find((s) => s.userId === e.target.value);
                            setFacultyList((prev) =>
                              prev.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      teacherId: e.target.value,
                                      name: selected ? `${selected.firstName} ${selected.lastName}` : item.name,
                                      detail: selected?.designation && !item.detail ? selected.designation : item.detail,
                                    }
                                  : item,
                              ),
                            );
                          }}
                        >
                          {staff.map((member) => (
                            <MenuItem key={member.userId} value={member.userId}>
                              {member.firstName} {member.lastName} ({member.designation})
                            </MenuItem>
                          ))}
                        </TextField>
                        <TextField
                          fullWidth
                          size="small"
                          label="Display name"
                          value={faculty.name}
                          onChange={(e) =>
                            setFacultyList((prev) =>
                              prev.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)),
                            )
                          }
                        />
                        <IconButton
                          aria-label="Remove faculty"
                          onClick={() => setFacultyList((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <DeleteOutlineOutlined />
                        </IconButton>
                      </Stack>
                      <TextField
                        fullWidth
                        size="small"
                        label="Bio / details"
                        value={faculty.detail}
                        onChange={(e) =>
                          setFacultyList((prev) =>
                            prev.map((item, i) => (i === index ? { ...item, detail: e.target.value } : item)),
                          )
                        }
                      />
                      <ImageUpload
                        label="Faculty photo"
                        entityType="org_page"
                        entityId={orgId}
                        value={faculty.image}
                        imageUrl={faculty.imagePreview}
                        fallbackText={faculty.name?.[0] ?? "F"}
                        disabled={saving}
                        onChange={(key, previewUrl) =>
                          setFacultyList((prev) =>
                            prev.map((item, i) =>
                              i === index ? { ...item, image: key, imagePreview: previewUrl ?? null } : item,
                            ),
                          )
                        }
                        onUploadingChange={handleUploadingChange}
                      />
                    </Stack>
                  </Paper>
                ))}
              </Stack>
            )}
          </Box>

          <Divider />

          <Box>
            <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>
              Location & Branches
            </Typography>
            <Stack spacing={2}>
              <TextField
                fullWidth
                size="small"
                label="Google Maps location URL"
                placeholder="https://maps.google.com/?q=..."
                value={googleLocation}
                onChange={(e) => setGoogleLocation(e.target.value)}
              />

              {branches.length > 0 && (
                <Box>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    Select branches to display on the organisation page:
                  </Typography>
                  <Stack direction="row" flexWrap="wrap" gap={1}>
                    {branches.map((branch) => {
                      const selected = selectedBranchIds.includes(branch.id);
                      return (
                        <Chip
                          key={branch.id}
                          label={`${branch.branchName} (${branch.branchCode})`}
                          color={selected ? "primary" : "default"}
                          variant={selected ? "filled" : "outlined"}
                          onClick={() => toggleBranch(branch.id)}
                        />
                      );
                    })}
                  </Stack>
                </Box>
              )}

              <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
                <TextField
                  fullWidth
                  size="small"
                  label="Address line"
                  value={address.line1}
                  onChange={(e) => setAddress((prev) => ({ ...prev, line1: e.target.value }))}
                />
                <TextField
                  fullWidth
                  size="small"
                  label="City"
                  value={address.city}
                  onChange={(e) => setAddress((prev) => ({ ...prev, city: e.target.value }))}
                />
                <TextField
                  fullWidth
                  size="small"
                  label="State"
                  value={address.state}
                  onChange={(e) => setAddress((prev) => ({ ...prev, state: e.target.value }))}
                />
              </Stack>
              <Stack direction={{ xs: "column", md: "row" }} spacing={1.5}>
                <TextField
                  fullWidth
                  size="small"
                  label="Postal code"
                  value={address.postalCode}
                  onChange={(e) => setAddress((prev) => ({ ...prev, postalCode: e.target.value }))}
                />
                <TextField
                  fullWidth
                  size="small"
                  label="Country"
                  value={address.country}
                  onChange={(e) => setAddress((prev) => ({ ...prev, country: e.target.value }))}
                />
              </Stack>
            </Stack>
          </Box>

          <Stack direction="row" justifyContent="flex-end" spacing={1.5}>
            {editing && (
              <Button variant="outlined" size="large" onClick={() => setEditing(false)} disabled={saving}>
                Cancel
              </Button>
            )}
            <Button
              variant="contained"
              size="large"
              disabled={saving || activeUploads > 0 || stubChecking || Boolean(stubCheck && !stubCheck.available)}
              onClick={() => void handleSubmit()}
            >
              {saving ? (editing ? "Saving…" : "Creating…") : editing ? "Save Changes" : "Create Organisation Page"}
            </Button>
          </Stack>
        </Stack>
      </Paper>
    </Stack>
  );
}
