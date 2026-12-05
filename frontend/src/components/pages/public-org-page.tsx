"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import {
  Avatar,
  Box,
  Button,
  Chip,
  Container,
  Dialog,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import CampaignOutlined from "@mui/icons-material/CampaignOutlined";
import ChatOutlined from "@mui/icons-material/ChatOutlined";
import ChevronLeftOutlined from "@mui/icons-material/ChevronLeftOutlined";
import ChevronRightOutlined from "@mui/icons-material/ChevronRightOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import ContentCopyOutlined from "@mui/icons-material/ContentCopyOutlined";
import DirectionsOutlined from "@mui/icons-material/DirectionsOutlined";
import EmailOutlined from "@mui/icons-material/EmailOutlined";
import Facebook from "@mui/icons-material/Facebook";
import Instagram from "@mui/icons-material/Instagram";
import LinkedIn from "@mui/icons-material/LinkedIn";
import LocationOnOutlined from "@mui/icons-material/LocationOnOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import PersonOutline from "@mui/icons-material/PersonOutline";
import PhoneOutlined from "@mui/icons-material/PhoneOutlined";
import PushPinOutlined from "@mui/icons-material/PushPinOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import ShareOutlined from "@mui/icons-material/ShareOutlined";
import XIcon from "@mui/icons-material/X";
import ZoomInOutlined from "@mui/icons-material/ZoomInOutlined";
import { BrandLockup } from "@/components/layout/brand-logo";
import { sanitizeRichHtml } from "@/lib/sanitize-html";
import type {
  OrgPage,
  OrgPageAnnouncement,
  OrgPageAnnouncementItem,
  OrgPageFaculty,
  OrgPageImage,
  OrgPageImageItem,
} from "@/types/domain";

const FONT_STACK =
  'var(--font-inter), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const HEADING_COLOR = "#0F172A";
const BODY_COLOR = "#334155";
const MUTED_COLOR = "#64748B";
const BORDER_COLOR = "rgba(15, 23, 42, 0.08)";

interface NormalizedImage {
  url: string;
  alt: string;
  caption?: string;
  focalX?: number;
  focalY?: number;
}

interface NormalizedAnnouncement {
  text: string;
  title?: string;
  link?: string;
  pinned?: boolean;
  expiresAt?: string;
}

interface SectionNavItem {
  id: string;
  label: string;
}

function formatStubTitle(stub: string): string {
  return stub
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatAddress(address: Record<string, unknown> | null | undefined): string {
  if (!address) return "";
  return Object.values(address)
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(", ");
}

function getOrgTypeLabel(type: number | undefined): string | null {
  if (type === 1) return "School";
  if (type === 2) return "Coaching Institute";
  return null;
}

function normalizeHexColor(color: string | null | undefined): string {
  if (color && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color.trim())) {
    return color.trim();
  }
  return "#1B4370";
}

function normalizeImages(items: OrgPageImageItem[], fallbackPrefix: string): NormalizedImage[] {
  return items
    .map((item, idx): NormalizedImage | null => {
      if (typeof item === "string") {
        const url = item.trim();
        return url ? { url, alt: `${fallbackPrefix} ${idx + 1}` } : null;
      }
      if (item && typeof item === "object" && typeof item.url === "string" && item.url.trim()) {
        const imgObj = item as OrgPageImage;
        return {
          url: imgObj.url.trim(),
          alt: imgObj.alt?.trim() || `${fallbackPrefix} ${idx + 1}`,
          ...(imgObj.caption?.trim() ? { caption: imgObj.caption.trim() } : {}),
          ...(typeof imgObj.focalX === "number" ? { focalX: imgObj.focalX } : {}),
          ...(typeof imgObj.focalY === "number" ? { focalY: imgObj.focalY } : {}),
        };
      }
      return null;
    })
    .filter((img): img is NormalizedImage => img !== null);
}

function sanitizeAnnouncementLink(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URLs
  }
  return undefined;
}

function normalizeAnnouncements(items: OrgPageAnnouncementItem[]): NormalizedAnnouncement[] {
  const now = Date.now();
  return items
    .map((item): NormalizedAnnouncement | null => {
      if (typeof item === "string") {
        const text = item.trim();
        return text ? { text } : null;
      }
      if (item && typeof item === "object" && typeof item.text === "string" && item.text.trim()) {
        const ann = item as OrgPageAnnouncement;
        if (ann.expiresAt) {
          const expiry = Date.parse(ann.expiresAt);
          if (Number.isFinite(expiry) && expiry <= now) {
            return null;
          }
        }
        const link = sanitizeAnnouncementLink(ann.link);
        return {
          text: ann.text.trim(),
          ...(ann.title?.trim() ? { title: ann.title.trim() } : {}),
          ...(link ? { link } : {}),
          ...(ann.pinned ? { pinned: true } : {}),
          ...(ann.expiresAt ? { expiresAt: ann.expiresAt } : {}),
        };
      }
      return null;
    })
    .filter((ann): ann is NormalizedAnnouncement => ann !== null)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function toWhatsappHref(whatsapp: string): string {
  return `https://wa.me/${whatsapp.replace(/\D/g, "")}`;
}

function toDirectionsHref(googleLocation: string | null | undefined, fallbackAddress: string): string | null {
  if (googleLocation && googleLocation.trim()) {
    return googleLocation.trim();
  }
  if (fallbackAddress.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackAddress.trim())}`;
  }
  return null;
}

function getSocialMeta(rawUrl: string): { label: string; icon: ReactElement } | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "instagram.com" || host.endsWith(".instagram.com")) {
      return { label: "Instagram", icon: <Instagram fontSize="small" /> };
    }
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com" || host.endsWith(".fb.com")) {
      return { label: "Facebook", icon: <Facebook fontSize="small" /> };
    }
    if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
      return { label: "LinkedIn", icon: <LinkedIn fontSize="small" /> };
    }
    return null;
  } catch {
    return null;
  }
}

function FacultyCard({
  faculty,
  accentColor,
}: {
  faculty: OrgPageFaculty;
  accentColor: string;
}): ReactElement {
  const [imgError, setImgError] = useState(false);
  const showImage = Boolean(faculty.image && !imgError);
  const roleOrSubject = [faculty.role, faculty.subject].filter(Boolean).join(" • ");
  const qualOrExp = [faculty.qualification, faculty.experience].filter(Boolean).join(" • ");

  return (
    <Box
      sx={{
        border: `1px solid ${BORDER_COLOR}`,
        borderRadius: 2,
        overflow: "hidden",
        bgcolor: "#FFFFFF",
        display: "flex",
        flexDirection: "column",
        height: "100%",
      }}
    >
      <Box
        sx={{
          position: "relative",
          width: "100%",
          aspectRatio: "4 / 5",
          bgcolor: alpha(accentColor, 0.06),
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {showImage ? (
          <Box
            component="img"
            src={faculty.image}
            alt={faculty.name}
            loading="lazy"
            onError={() => setImgError(true)}
            sx={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center top",
              display: "block",
            }}
          />
        ) : (
          <Stack alignItems="center" spacing={0.75} sx={{ color: alpha(accentColor, 0.7) }}>
            <PersonOutline sx={{ fontSize: 44 }} />
            <Typography sx={{ fontSize: "1.25rem", fontWeight: 700, fontFamily: FONT_STACK }}>
              {faculty.name.charAt(0).toUpperCase()}
            </Typography>
          </Stack>
        )}
      </Box>

      <Box sx={{ p: 1.75, flex: 1 }}>
        <Typography
          sx={{
            fontFamily: FONT_STACK,
            fontSize: { xs: "15px", md: "16px" },
            fontWeight: 600,
            color: HEADING_COLOR,
            lineHeight: 1.35,
          }}
        >
          {faculty.name}
        </Typography>

        {roleOrSubject && (
          <Typography
            sx={{
              fontFamily: FONT_STACK,
              fontSize: { xs: "13px", md: "14px" },
              fontWeight: 500,
              color: accentColor,
              mt: 0.4,
              lineHeight: 1.4,
            }}
          >
            {roleOrSubject}
          </Typography>
        )}

        {qualOrExp && (
          <Typography
            sx={{
              fontFamily: FONT_STACK,
              fontSize: { xs: "13px", md: "14px" },
              fontWeight: 400,
              color: MUTED_COLOR,
              mt: 0.4,
              lineHeight: 1.45,
            }}
          >
            {qualOrExp}
          </Typography>
        )}

        {faculty.detail && (
          <Typography
            sx={{
              fontFamily: FONT_STACK,
              fontSize: { xs: "13px", md: "14px" },
              fontWeight: 400,
              color: BODY_COLOR,
              mt: 0.75,
              lineHeight: 1.5,
            }}
          >
            {faculty.detail}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

export function PublicOrgPage({
  page,
  embedded = false,
  isLoggedIn = false,
}: {
  page: OrgPage;
  embedded?: boolean;
  isLoggedIn?: boolean;
}): ReactElement {
  const orgName = page.organisation?.name?.trim() || formatStubTitle(page.stub);
  const orgTagline = page.organisation?.tagline?.trim() || null;
  const orgLogo = page.organisation?.logo || null;
  const orgTypeLabel = getOrgTypeLabel(page.organisation?.type);
  const accentColor = normalizeHexColor(page.primaryColor);

  const banners = useMemo(() => normalizeImages(page.bannerImages, `${orgName} banner`), [page.bannerImages, orgName]);
  const gallery = useMemo(() => normalizeImages(page.albumImages, `${orgName} photo`), [page.albumImages, orgName]);
  const visibleAnnouncements = useMemo(() => normalizeAnnouncements(page.announcements), [page.announcements]);

  const contentHtml =
    page.contentText && typeof page.contentText.html === "string"
      ? sanitizeRichHtml(page.contentText.html)
      : null;
  const contentBody =
    page.contentText && typeof page.contentText.body === "string" && page.contentText.body.trim()
      ? page.contentText.body.trim()
      : null;
  const hasAbout = Boolean(contentHtml || contentBody);

  const formattedAddress = formatAddress(page.address);

  const primaryPhone = useMemo(() => {
    const fromContacts = page.contactDetails.find((c) => c.phoneNumber?.trim())?.phoneNumber?.trim();
    const fromBranches = page.branches.find((b) => b.phoneNumber?.trim())?.phoneNumber?.trim();
    return fromContacts || fromBranches || null;
  }, [page.contactDetails, page.branches]);

  const primaryWhatsapp = useMemo(() => {
    const fromContacts = page.contactDetails.find((c) => c.whatsappContact?.trim())?.whatsappContact?.trim();
    const fromBranches = page.branches.find((b) => b.whatsappContact?.trim())?.whatsappContact?.trim();
    return fromContacts || fromBranches || null;
  }, [page.contactDetails, page.branches]);

  const allowedSocialLinks = useMemo(
    () =>
      page.socialMedia
        .map((url) => {
          const meta = getSocialMeta(url);
          return meta ? { url, ...meta } : null;
        })
        .filter((item): item is { url: string; label: string; icon: ReactElement } => item !== null),
    [page.socialMedia],
  );

  const directionsHref = toDirectionsHref(page.googleLocation, formattedAddress);
  const hasMobileStickyActions = Boolean(primaryPhone || primaryWhatsapp || directionsHref);
  const hasBranches = page.branches.length > 0;
  const hasAnnouncements = visibleAnnouncements.length > 0;
  const hasContactDetails = page.contactDetails.length > 0;
  const hasLocationInfo = Boolean(formattedAddress || directionsHref);
  const hasSocialLinks = allowedSocialLinks.length > 0;
  const hasSidebar = hasAnnouncements || hasContactDetails || hasLocationInfo || hasSocialLinks || hasBranches;

  const navItems: SectionNavItem[] = useMemo(() => {
    const items: SectionNavItem[] = [];
    if (hasAnnouncements) items.push({ id: "notice-board", label: "Notice Board" });
    if (hasAbout) items.push({ id: "about", label: "About" });
    if (hasContactDetails) items.push({ id: "contact", label: "Contact Us" });
    if (hasLocationInfo) items.push({ id: "address", label: "Address" });
    if (hasSocialLinks) items.push({ id: "follow-us", label: "Follow Us" });
    if (hasBranches) items.push({ id: "branches", label: "Branches" });
    if (page.featuringFaculty.length > 0) items.push({ id: "faculty", label: "Faculty" });
    if (gallery.length > 0) items.push({ id: "gallery", label: "Gallery" });
    return items;
  }, [hasAnnouncements, hasAbout, hasContactDetails, hasLocationInfo, hasSocialLinks, hasBranches, page.featuringFaculty.length, gallery.length]);

  const theme = useTheme();
  const [activeBannerIndex, setActiveBannerIndex] = useState(0);
  const [activeNavId, setActiveNavId] = useState<string>("");
  const [lightboxState, setLightboxState] = useState<{ images: NormalizedImage[]; index: number } | null>(null);
  const [shareAnchorEl, setShareAnchorEl] = useState<HTMLElement | null>(null);
  const [copyNoticeOpen, setCopyNoticeOpen] = useState(false);

  const getCurrentShareUrl = useCallback((): string => {
    if (typeof window !== "undefined") {
      return window.location.href;
    }
    return `https://edbook.in/${page.stub}`;
  }, [page.stub]);

  const handleCopyShareLink = useCallback(async (): Promise<void> => {
    const url = getCurrentShareUrl();
    setShareAnchorEl(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopyNoticeOpen(true);
    } catch {
      // ignore clipboard errors
    }
  }, [getCurrentShareUrl]);
  const safeBannerIndex = banners.length > 0 ? activeBannerIndex % banners.length : 0;
  const resolvedActiveNavId =
    navItems.some((item) => item.id === activeNavId) ? activeNavId : (navItems[0]?.id ?? "");

  useEffect(() => {
    if (banners.length <= 1) return;
    const interval = setInterval(() => {
      setActiveBannerIndex((prev) => (prev + 1) % banners.length);
    }, 8_000);
    return () => clearInterval(interval);
  }, [banners.length]);

  useEffect(() => {
    if (navItems.length === 0) return;
    const elements = navItems
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveNavId(visible[0].target.id);
        }
      },
      { rootMargin: "-72px 0px -55% 0px", threshold: 0.05 },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [navItems]);

  const handleNavClick = useCallback((id: string): void => {
    setActiveNavId(id);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const openLightbox = useCallback((images: NormalizedImage[], index: number): void => {
    if (images.length === 0) return;
    setLightboxState({ images, index });
  }, []);

  const closeLightbox = useCallback((): void => {
    setLightboxState(null);
  }, []);

  const stepLightbox = useCallback((delta: number): void => {
    setLightboxState((prev) => {
      if (!prev || prev.images.length <= 1) return prev;
      const nextIndex = (prev.index + delta + prev.images.length) % prev.images.length;
      return { ...prev, index: nextIndex };
    });
  }, []);

  useEffect(() => {
    if (!lightboxState) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowLeft") stepLightbox(-1);
      if (event.key === "ArrowRight") stepLightbox(1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxState, closeLightbox, stepLightbox]);

  const activeLightboxImage = lightboxState ? lightboxState.images[lightboxState.index] : null;

  const galleryGridCols = useMemo(() => {
    if (gallery.length === 1) return { xs: "1fr" };
    if (gallery.length === 2) return { xs: "repeat(2, minmax(0, 1fr))" };
    if (gallery.length === 3) return { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" };
    return {
      xs: "repeat(2, minmax(0, 1fr))",
      sm: "repeat(3, minmax(0, 1fr))",
      md: "repeat(4, minmax(0, 1fr))",
    };
  }, [gallery.length]);

  const galleryMaxWidth = gallery.length === 1 ? 520 : gallery.length === 2 ? 780 : "100%";

  return (
    <Box
      sx={{
        minHeight: embedded ? "auto" : "100vh",
        bgcolor: "#FFFFFF",
        color: BODY_COLOR,
        fontFamily: FONT_STACK,
        pb: !embedded && hasMobileStickyActions ? { xs: 9, md: 0 } : 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Mobile-only Top Bar: EdBook logo + wordmark on left, Portal Sign in on right */}
      {!embedded && (
        <Box
          sx={{
            display: { xs: "block", sm: "none" },
            bgcolor: "#FFFFFF",
            borderBottom: `1px solid ${BORDER_COLOR}`,
            py: 1,
          }}
        >
          <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Link href="/" style={{ textDecoration: "none", color: "inherit" }}>
                <BrandLockup size="sm" />
              </Link>
              {!isLoggedIn && (
                <Link href="/login" style={{ textDecoration: "none" }}>
                  <Button
                    variant="outlined"
                    size="small"
                    sx={{
                      fontFamily: FONT_STACK,
                      fontSize: "12.5px",
                      py: 0.4,
                      px: 1.25,
                      borderColor: alpha(accentColor, 0.35),
                      color: accentColor,
                      "&:hover": { borderColor: accentColor, bgcolor: alpha(accentColor, 0.04) },
                    }}
                  >
                    Portal Sign in
                  </Button>
                </Link>
              )}
            </Stack>
          </Container>
        </Box>
      )}

      {/* Organisation Identity Header with EdBook Lockup & Portal Sign In on the right (desktop/tablet) */}
      <Box
        component="header"
        sx={{
          bgcolor: "#FFFFFF",
          borderBottom: `1px solid ${BORDER_COLOR}`,
          py: { xs: 2, md: 2.5 },
        }}
      >
        <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", sm: "center" }}
            spacing={2}
          >
            <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 0 }}>
              <Avatar
                src={orgLogo || undefined}
                alt={orgName}
                variant="rounded"
                sx={{
                  width: { xs: 52, md: 64 },
                  height: { xs: 52, md: 64 },
                  bgcolor: alpha(accentColor, 0.08),
                  color: accentColor,
                  border: `1px solid ${alpha(accentColor, 0.18)}`,
                  fontWeight: 700,
                  fontSize: "1.25rem",
                  fontFamily: FONT_STACK,
                  flexShrink: 0,
                }}
              >
                {orgName.charAt(0).toUpperCase()}
              </Avatar>

              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography
                    component="h1"
                    sx={{
                      fontFamily: FONT_STACK,
                      fontSize: { xs: "24px", md: "30px" },
                      fontWeight: 700,
                      color: HEADING_COLOR,
                      lineHeight: 1.2,
                      letterSpacing: "-0.015em",
                    }}
                  >
                    {orgName}
                  </Typography>
                  {orgTypeLabel && (
                    <Chip
                      icon={<SchoolOutlined sx={{ fontSize: "0.9rem !important" }} />}
                      label={orgTypeLabel}
                      size="small"
                      sx={{
                        height: 24,
                        fontFamily: FONT_STACK,
                        fontSize: "12px",
                        bgcolor: alpha(accentColor, 0.08),
                        color: accentColor,
                        border: `1px solid ${alpha(accentColor, 0.2)}`,
                      }}
                    />
                  )}
                </Stack>

                {orgTagline && (
                  <Typography
                    sx={{
                      fontFamily: FONT_STACK,
                      fontSize: { xs: "14px", md: "16px" },
                      fontWeight: 400,
                      color: MUTED_COLOR,
                      mt: 0.35,
                      lineHeight: 1.4,
                    }}
                  >
                    {orgTagline}
                  </Typography>
                )}
              </Box>
            </Stack>

            {!embedded && (
              <Stack
                alignItems="flex-end"
                spacing={1}
                sx={{ display: { xs: "none", sm: "flex" }, flexShrink: 0 }}
              >
                <Link href="/" style={{ textDecoration: "none", color: "inherit" }}>
                  <BrandLockup size="sm" />
                </Link>
                {!isLoggedIn && (
                  <Link href="/login" style={{ textDecoration: "none" }}>
                    <Button
                      variant="outlined"
                      size="small"
                      sx={{
                        fontFamily: FONT_STACK,
                        fontSize: "13px",
                        py: 0.45,
                        px: 1.5,
                        borderColor: alpha(accentColor, 0.35),
                        color: accentColor,
                        "&:hover": { borderColor: accentColor, bgcolor: alpha(accentColor, 0.04) },
                      }}
                    >
                      Portal Sign in
                    </Button>
                  </Link>
                )}
              </Stack>
            )}
          </Stack>
        </Container>
      </Box>

      {/* Sticky Section Navigation + Share Button (just above the banner) */}
      <Box
        component="nav"
        aria-label="Page sections"
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          bgcolor: "rgba(255, 255, 255, 0.96)",
          backdropFilter: "blur(8px)",
          borderBottom: `1px solid ${BORDER_COLOR}`,
        }}
      >
        <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
            <Stack
              direction="row"
              spacing={0.5}
              sx={{
                overflowX: "auto",
                py: 0.75,
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              }}
            >
              {navItems.map((item) => {
                const isActive = item.id === resolvedActiveNavId;
                return (
                  <Button
                    key={item.id}
                    component="a"
                    href={`#${item.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNavClick(item.id);
                    }}
                    size="small"
                    sx={{
                      flexShrink: 0,
                      fontFamily: FONT_STACK,
                      fontSize: "13px",
                      fontWeight: isActive ? 600 : 500,
                      color: isActive ? accentColor : MUTED_COLOR,
                      bgcolor: isActive ? alpha(accentColor, 0.08) : "transparent",
                      px: 1.5,
                      py: 0.6,
                      borderRadius: 1.5,
                      "&:hover": {
                        color: accentColor,
                        bgcolor: alpha(accentColor, 0.06),
                      },
                    }}
                  >
                    {item.label}
                  </Button>
                );
              })}
            </Stack>

            <Button
              size="small"
              variant="outlined"
              startIcon={<ShareOutlined sx={{ fontSize: 16 }} />}
              onClick={(e) => setShareAnchorEl(e.currentTarget)}
              sx={{
                flexShrink: 0,
                fontFamily: FONT_STACK,
                fontSize: "12.5px",
                py: 0.45,
                px: 1.25,
                borderColor: BORDER_COLOR,
                color: HEADING_COLOR,
                "&:hover": {
                  borderColor: accentColor,
                  color: accentColor,
                  bgcolor: alpha(accentColor, 0.04),
                },
              }}
            >
              Share
            </Button>
          </Stack>
        </Container>
      </Box>

      <Menu
        anchorEl={shareAnchorEl}
        open={Boolean(shareAnchorEl)}
        onClose={() => setShareAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <MenuItem onClick={() => void handleCopyShareLink()}>
          <ListItemIcon>
            <ContentCopyOutlined fontSize="small" />
          </ListItemIcon>
          <ListItemText>Copy link</ListItemText>
        </MenuItem>
        <MenuItem
          component="a"
          href={`https://wa.me/?text=${encodeURIComponent(`${orgName} — ${getCurrentShareUrl()}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setShareAnchorEl(null)}
        >
          <ListItemIcon>
            <ChatOutlined fontSize="small" sx={{ color: "#16A34A" }} />
          </ListItemIcon>
          <ListItemText>WhatsApp</ListItemText>
        </MenuItem>
        <MenuItem
          component="a"
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(getCurrentShareUrl())}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setShareAnchorEl(null)}
        >
          <ListItemIcon>
            <Facebook fontSize="small" />
          </ListItemIcon>
          <ListItemText>Facebook</ListItemText>
        </MenuItem>
        <MenuItem
          component="a"
          href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(getCurrentShareUrl())}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setShareAnchorEl(null)}
        >
          <ListItemIcon>
            <LinkedIn fontSize="small" />
          </ListItemIcon>
          <ListItemText>LinkedIn</ListItemText>
        </MenuItem>
        <MenuItem
          component="a"
          href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(getCurrentShareUrl())}&text=${encodeURIComponent(orgName)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setShareAnchorEl(null)}
        >
          <ListItemIcon>
            <XIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>X</ListItemText>
        </MenuItem>
      </Menu>

      <Snackbar
        open={copyNoticeOpen}
        autoHideDuration={2500}
        onClose={() => setCopyNoticeOpen(false)}
        message="Page link copied to clipboard"
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      />

      {/* Full-Width Banner Carousel */}
      {banners.length > 0 && (
        <Box
          sx={{
            position: "relative",
            width: "100%",
            height: { xs: 240, sm: 340, md: 430 },
            overflow: "hidden",
            bgcolor: "#0F172A",
          }}
        >
              {banners.map((banner, idx) => (
                <Box
                  key={`${banner.url}-${idx}`}
                  onClick={() => openLightbox(banners, idx)}
                  sx={{
                    position: "absolute",
                    inset: 0,
                    cursor: "pointer",
                    opacity: idx === safeBannerIndex ? 1 : 0,
                    transition: "opacity 500ms ease-in-out",
                    pointerEvents: idx === safeBannerIndex ? "auto" : "none",
                  }}
                >
                  <Box
                    component="img"
                    src={banner.url}
                    alt={banner.alt}
                    sx={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: `${banner.focalX ?? 50}% ${banner.focalY ?? 50}%`,
                      display: "block",
                    }}
                  />
                  {banner.caption && (
                    <Box
                      sx={{
                        position: "absolute",
                        insetInline: 0,
                        bottom: 0,
                        background: "linear-gradient(to top, rgba(15, 23, 42, 0.72), transparent)",
                        px: 2.5,
                        pt: 4,
                        pb: banners.length > 1 ? 4.5 : 2,
                      }}
                    >
                      <Typography sx={{ color: "common.white", fontSize: "14px", fontWeight: 500, fontFamily: FONT_STACK }}>
                        {banner.caption}
                      </Typography>
                    </Box>
                  )}
                </Box>
              ))}

              {banners.length > 1 && (
                <>
                  <IconButton
                    aria-label="Previous banner"
                    onClick={() => setActiveBannerIndex((prev) => (prev - 1 + banners.length) % banners.length)}
                    size="small"
                    sx={{
                      position: "absolute",
                      left: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      bgcolor: "rgba(15, 23, 42, 0.52)",
                      color: "common.white",
                      "&:hover": { bgcolor: "rgba(15, 23, 42, 0.75)" },
                    }}
                  >
                    <ChevronLeftOutlined />
                  </IconButton>
                  <IconButton
                    aria-label="Next banner"
                    onClick={() => setActiveBannerIndex((prev) => (prev + 1) % banners.length)}
                    size="small"
                    sx={{
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      bgcolor: "rgba(15, 23, 42, 0.52)",
                      color: "common.white",
                      "&:hover": { bgcolor: "rgba(15, 23, 42, 0.75)" },
                    }}
                  >
                    <ChevronRightOutlined />
                  </IconButton>
                  <Stack
                    direction="row"
                    spacing={0.75}
                    sx={{
                      position: "absolute",
                      bottom: 12,
                      left: "50%",
                      transform: "translateX(-50%)",
                      bgcolor: "rgba(15, 23, 42, 0.48)",
                      px: 1.25,
                      py: 0.6,
                      borderRadius: 99,
                    }}
                  >
                    {banners.map((_, idx) => (
                      <Box
                        key={idx}
                        component="button"
                        type="button"
                        aria-label={`Show banner ${idx + 1}`}
                        onClick={() => setActiveBannerIndex(idx)}
                        sx={{
                          width: idx === safeBannerIndex ? 20 : 8,
                          height: 8,
                          borderRadius: 99,
                          border: 0,
                          p: 0,
                          cursor: "pointer",
                          bgcolor: idx === safeBannerIndex ? "common.white" : "rgba(255,255,255,0.5)",
                          transition: "all 200ms ease",
                        }}
                      />
                    ))}
                  </Stack>
                </>
              )}
        </Box>
      )}

      {/* Main Content Sections */}
      <Box component="main" sx={{ flex: 1 }}>
        {/* Two-column layout: About (70%) + Sidebar: Notice Board & Our Branches (30%) */}
        {(hasAbout || hasSidebar) && (
          <Box
            sx={{
              py: { xs: 3.5, md: 5 },
              borderBottom: `1px solid ${BORDER_COLOR}`,
            }}
          >
            <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    md: hasAbout && hasSidebar ? "minmax(0, 7fr) minmax(0, 3fr)" : "1fr",
                  },
                  gap: { xs: 3, md: 4 },
                  alignItems: "start",
                }}
              >
                {/* Left Column (70% on desktop, 2nd on mobile): About */}
                {hasAbout && (
                  <Box
                    component="section"
                    id="about"
                    sx={{
                      gridColumn: { md: 1 },
                      gridRow: { md: 1 },
                      order: { xs: 2, md: "unset" },
                      scrollMarginTop: 64,
                    }}
                  >
                    <Typography
                      component="h2"
                      sx={{
                        fontFamily: FONT_STACK,
                        fontSize: { xs: "20px", md: "24px" },
                        fontWeight: 600,
                        color: "secondary.main",
                        mb: 2,
                      }}
                    >
                      About Us
                    </Typography>

                    {contentHtml ? (
                      <Box
                        className="org-about-html"
                        sx={{
                          fontFamily: FONT_STACK,
                          fontSize: { xs: "14px", md: "15px" },
                          fontWeight: 400,
                          lineHeight: 1.65,
                          color: "primary.main",
                          "& *": {
                            fontFamily: `${FONT_STACK} !important`,
                          },
                          "& p, & div, & li, & span": {
                            fontSize: "inherit !important",
                            lineHeight: "1.65 !important",
                            color: `${theme.palette.primary.main} !important`,
                          },
                          "& h2, & h3, & h4": {
                            fontSize: { xs: "16px !important", md: "18px !important" },
                            fontWeight: "600 !important",
                            color: `${theme.palette.secondary.main} !important`,
                            lineHeight: "1.35 !important",
                            mt: 3,
                            mb: 1,
                          },
                          "& > h2:first-of-type, & > h3:first-of-type, & > h4:first-of-type": {
                            mt: 0,
                          },
                          "& p": {
                            my: 1.5,
                          },
                          "& > p:first-of-type": {
                            mt: 0,
                          },
                          "& ul, & ol": {
                            pl: 3,
                            my: 1.5,
                          },
                          "& li": {
                            mb: 0.75,
                          },
                          "& strong, & b": {
                            fontWeight: "600 !important",
                            color: `${theme.palette.primary.main} !important`,
                          },
                          "& blockquote": {
                            borderLeft: `3px solid ${alpha(accentColor, 0.4)}`,
                            pl: 2,
                            py: 0.5,
                            my: 2,
                            color: `${MUTED_COLOR} !important`,
                          },
                          "& a": {
                            color: `${accentColor} !important`,
                            textDecoration: "underline",
                            textUnderlineOffset: "2px",
                          },
                        }}
                        dangerouslySetInnerHTML={{ __html: contentHtml }}
                      />
                    ) : (
                      <Typography
                        sx={{
                          fontFamily: FONT_STACK,
                          fontSize: { xs: "14px", md: "15px" },
                          fontWeight: 400,
                          lineHeight: 1.65,
                          color: "primary.main",
                          whiteSpace: "pre-line",
                        }}
                      >
                        {contentBody}
                      </Typography>
                    )}
                  </Box>
                )}

                {/* Right Column (30% on desktop): Notice Board & Our Branches */}
                {hasSidebar && (
                  <Box
                    sx={{
                      display: { xs: "contents", md: "flex" },
                      flexDirection: "column",
                      gap: 3,
                      gridColumn: { md: hasAbout ? 2 : 1 },
                      gridRow: { md: 1 },
                    }}
                  >
                    {/* Notice Board (1st on mobile) */}
                    {hasAnnouncements && (
                      <Box
                        component="section"
                        id="notice-board"
                        sx={{
                          order: { xs: 1, md: "unset" },
                          scrollMarginTop: 64,
                          border: `1px solid ${BORDER_COLOR}`,
                          borderRadius: 2,
                          overflow: "hidden",
                          bgcolor: "#FFFFFF",
                        }}
                      >
                        <Stack
                          direction="row"
                          spacing={1}
                          alignItems="center"
                          sx={{
                            "@keyframes noticeHeaderPulse": {
                              "0%, 100%": { backgroundColor: theme.palette.primary.main },
                              "50%": { backgroundColor: theme.palette.secondary.main },
                            },
                            bgcolor: "primary.main",
                            animation: "noticeHeaderPulse 3s ease-in-out infinite",
                            color: "#FFFFFF",
                            px: 2,
                            py: 1.25,
                          }}
                        >
                          <CampaignOutlined sx={{ fontSize: 19 }} />
                          <Typography
                            component="h2"
                            sx={{
                              fontFamily: FONT_STACK,
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                            }}
                          >
                            Notice Board
                          </Typography>
                        </Stack>

                        <Box sx={{ maxHeight: 280, overflowY: "auto" }}>
                          {visibleAnnouncements.map((item, idx) => (
                            <Box
                              key={`${item.text}-${idx}`}
                              sx={{
                                px: 2,
                                py: 1.35,
                                borderBottom:
                                  idx < visibleAnnouncements.length - 1 ? `1px solid ${BORDER_COLOR}` : "none",
                              }}
                            >
                              <Stack direction="row" spacing={1} alignItems="flex-start">
                                {item.pinned && (
                                  <PushPinOutlined
                                    sx={{ fontSize: 15, color: "#1B4370", mt: 0.3, flexShrink: 0 }}
                                  />
                                )}
                                <Typography
                                  sx={{
                                    fontFamily: FONT_STACK,
                                    fontSize: "13.5px",
                                    color: BODY_COLOR,
                                    lineHeight: 1.5,
                                  }}
                                >
                                  {item.title && (
                                    <Box
                                      component="strong"
                                      sx={{ fontWeight: 600, color: HEADING_COLOR, display: "block", mb: 0.25 }}
                                    >
                                      {item.title}
                                    </Box>
                                  )}
                                  {item.link ? (
                                    <Box
                                      component="a"
                                      href={item.link}
                                      target={item.link.startsWith("/") ? undefined : "_blank"}
                                      rel={item.link.startsWith("/") ? undefined : "noopener noreferrer"}
                                      sx={{
                                        color: accentColor,
                                        textDecoration: "none",
                                        fontWeight: 500,
                                        "&:hover": { textDecoration: "underline" },
                                      }}
                                    >
                                      {item.text}
                                      <OpenInNewOutlined sx={{ fontSize: 12.5, ml: 0.5, verticalAlign: "middle" }} />
                                    </Box>
                                  ) : (
                                    item.text
                                  )}
                                </Typography>
                              </Stack>
                            </Box>
                          ))}
                        </Box>
                      </Box>
                    )}

                    {/* Contact Us Section (just below Notice Board on desktop, 3rd on mobile) */}
                    {hasContactDetails && (
                      <Box
                        component="section"
                        id="contact"
                        sx={{
                          order: { xs: 3, md: "unset" },
                          scrollMarginTop: 64,
                          border: `1px solid ${BORDER_COLOR}`,
                          borderRadius: 2,
                          overflow: "hidden",
                          bgcolor: "#FFFFFF",
                        }}
                      >
                        <Box
                          sx={{
                            px: 2,
                            py: 1.25,
                            bgcolor: "primary.main",
                            color: "#FFFFFF",
                          }}
                        >
                          <Typography
                            component="h2"
                            sx={{
                              fontFamily: FONT_STACK,
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                            }}
                          >
                            Contact Us
                          </Typography>
                        </Box>

                        <Stack spacing={1.5} sx={{ p: 2 }}>
                          {page.contactDetails.map((contact, idx) => (
                            <Stack
                              key={idx}
                              spacing={0.75}
                              sx={{
                                pb: idx < page.contactDetails.length - 1 ? 1.25 : 0,
                                borderBottom:
                                  idx < page.contactDetails.length - 1 ? `1px solid ${BORDER_COLOR}` : "none",
                              }}
                            >
                              {contact.phoneNumber && (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <PhoneOutlined sx={{ fontSize: 15, color: accentColor }} />
                                  <Typography
                                    component="a"
                                    href={toTelHref(contact.phoneNumber)}
                                    sx={{
                                      fontFamily: FONT_STACK,
                                      fontSize: "13.5px",
                                      color: HEADING_COLOR,
                                      textDecoration: "none",
                                      "&:hover": { textDecoration: "underline" },
                                    }}
                                  >
                                    {contact.phoneNumber}
                                  </Typography>
                                </Stack>
                              )}
                              {contact.whatsappContact && (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <ChatOutlined sx={{ fontSize: 15, color: "#16A34A" }} />
                                  <Typography
                                    component="a"
                                    href={toWhatsappHref(contact.whatsappContact)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    sx={{
                                      fontFamily: FONT_STACK,
                                      fontSize: "13.5px",
                                      color: HEADING_COLOR,
                                      textDecoration: "none",
                                      "&:hover": { textDecoration: "underline" },
                                    }}
                                  >
                                    WhatsApp: {contact.whatsappContact}
                                  </Typography>
                                </Stack>
                              )}
                              {contact.email && (
                                <Stack direction="row" spacing={1} alignItems="center">
                                  <EmailOutlined sx={{ fontSize: 15, color: accentColor }} />
                                  <Typography
                                    component="a"
                                    href={`mailto:${contact.email}`}
                                    sx={{
                                      fontFamily: FONT_STACK,
                                      fontSize: "13.5px",
                                      color: HEADING_COLOR,
                                      textDecoration: "none",
                                      wordBreak: "break-word",
                                      "&:hover": { textDecoration: "underline" },
                                    }}
                                  >
                                    {contact.email}
                                  </Typography>
                                </Stack>
                              )}
                            </Stack>
                          ))}
                        </Stack>
                      </Box>
                    )}

                    {/* Separate Address Section (below Contact Us on desktop, 4th on mobile) */}
                    {hasLocationInfo && (
                      <Box
                        component="section"
                        id="address"
                        sx={{
                          order: { xs: 4, md: "unset" },
                          scrollMarginTop: 64,
                          border: `1px solid ${BORDER_COLOR}`,
                          borderRadius: 2,
                          overflow: "hidden",
                          bgcolor: "#FFFFFF",
                        }}
                      >
                        <Box
                          sx={{
                            px: 2,
                            py: 1.25,
                            bgcolor: "primary.main",
                            color: "#FFFFFF",
                          }}
                        >
                          <Typography
                            component="h2"
                            sx={{
                              fontFamily: FONT_STACK,
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                            }}
                          >
                            Address
                          </Typography>
                        </Box>

                        <Stack spacing={1} sx={{ p: 2 }}>
                          {formattedAddress && (
                            <Stack direction="row" spacing={1} alignItems="flex-start">
                              <LocationOnOutlined sx={{ fontSize: 16, color: MUTED_COLOR, mt: 0.2 }} />
                              <Typography
                                sx={{ fontFamily: FONT_STACK, fontSize: "13.5px", color: BODY_COLOR, lineHeight: 1.45 }}
                              >
                                {formattedAddress}
                              </Typography>
                            </Stack>
                          )}
                          {directionsHref && (
                            <Typography
                              component="a"
                              href={directionsHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              sx={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 0.5,
                                fontFamily: FONT_STACK,
                                fontSize: "13px",
                                fontWeight: 500,
                                color: accentColor,
                                textDecoration: "none",
                                "&:hover": { textDecoration: "underline" },
                              }}
                            >
                              <DirectionsOutlined sx={{ fontSize: 15 }} />
                              View on Google Maps
                              <OpenInNewOutlined sx={{ fontSize: 13 }} />
                            </Typography>
                          )}
                        </Stack>
                      </Box>
                    )}

                    {/* Separate Follow Us Section (just below Address on desktop, 5th on mobile) */}
                    {hasSocialLinks && (
                      <Box
                        component="section"
                        id="follow-us"
                        sx={{
                          order: { xs: 5, md: "unset" },
                          scrollMarginTop: 64,
                          border: `1px solid ${BORDER_COLOR}`,
                          borderRadius: 2,
                          overflow: "hidden",
                          bgcolor: "#FFFFFF",
                        }}
                      >
                        <Box
                          sx={{
                            px: 2,
                            py: 1.25,
                            bgcolor: "primary.main",
                            color: "#FFFFFF",
                          }}
                        >
                          <Typography
                            component="h2"
                            sx={{
                              fontFamily: FONT_STACK,
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                            }}
                          >
                            Follow Us
                          </Typography>
                        </Box>

                        <Box
                          sx={{
                            p: 2,
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 1,
                          }}
                        >
                          {allowedSocialLinks.map((social, idx) => (
                            <Button
                              key={`${social.url}-${idx}`}
                              component="a"
                              href={social.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              size="small"
                              variant="outlined"
                              startIcon={social.icon}
                              sx={{
                                fontFamily: FONT_STACK,
                                fontSize: "12.5px",
                                px: 1.25,
                                py: 0.5,
                                borderColor: BORDER_COLOR,
                                color: HEADING_COLOR,
                                "&:hover": {
                                  borderColor: accentColor,
                                  color: accentColor,
                                  bgcolor: alpha(accentColor, 0.04),
                                },
                              }}
                            >
                              {social.label}
                            </Button>
                          ))}
                        </Box>
                      </Box>
                    )}

                    {/* Our Branches (6th on mobile, below Follow Us on desktop) */}
                    {hasBranches && (
                      <Box
                        component="section"
                        id="branches"
                        sx={{
                          order: { xs: 6, md: "unset" },
                          scrollMarginTop: 64,
                          border: `1px solid ${BORDER_COLOR}`,
                          borderRadius: 2,
                          overflow: "hidden",
                          bgcolor: "#FFFFFF",
                        }}
                      >
                        <Box
                          sx={{
                            px: 2,
                            py: 1.25,
                            bgcolor: "primary.main",
                            color: "#FFFFFF",
                          }}
                        >
                          <Typography
                            component="h2"
                            sx={{
                              fontFamily: FONT_STACK,
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                            }}
                          >
                            Our Branches
                          </Typography>
                        </Box>

                        <Box>
                          {page.branches.map((branch, idx) => {
                            const branchAddr = formatAddress(branch.address);
                            const branchDirections = toDirectionsHref(branch.googleLocation, branchAddr);
                            return (
                              <Box
                                key={branch.branchId}
                                sx={{
                                  px: 2,
                                  py: 1.5,
                                  borderBottom:
                                    idx < page.branches.length - 1 ? `1px solid ${BORDER_COLOR}` : "none",
                                }}
                              >
                                <Stack spacing={0.6}>
                                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                                    <Typography
                                      sx={{
                                        fontFamily: FONT_STACK,
                                        fontSize: "14px",
                                        fontWeight: 600,
                                        color: HEADING_COLOR,
                                      }}
                                    >
                                      {branch.branchName || "Campus"}
                                    </Typography>
                                    {branch.branchCode && (
                                      <Typography
                                        sx={{
                                          fontFamily: FONT_STACK,
                                          fontSize: "11.5px",
                                          fontWeight: 500,
                                          color: MUTED_COLOR,
                                        }}
                                      >
                                        {branch.branchCode}
                                      </Typography>
                                    )}
                                  </Stack>

                                  {branchAddr && (
                                    <Stack direction="row" spacing={0.75} alignItems="flex-start">
                                      <LocationOnOutlined sx={{ fontSize: 15, color: MUTED_COLOR, mt: 0.2 }} />
                                      <Typography sx={{ fontFamily: FONT_STACK, fontSize: "13px", color: BODY_COLOR, lineHeight: 1.45 }}>
                                        {branchAddr}
                                      </Typography>
                                    </Stack>
                                  )}

                                  {branch.phoneNumber && (
                                    <Stack direction="row" spacing={0.75} alignItems="center">
                                      <PhoneOutlined sx={{ fontSize: 14, color: accentColor }} />
                                      <Typography
                                        component="a"
                                        href={toTelHref(branch.phoneNumber)}
                                        sx={{
                                          fontFamily: FONT_STACK,
                                          fontSize: "13px",
                                          color: HEADING_COLOR,
                                          textDecoration: "none",
                                          "&:hover": { textDecoration: "underline" },
                                        }}
                                      >
                                        {branch.phoneNumber}
                                      </Typography>
                                    </Stack>
                                  )}

                                  {branch.email && (
                                    <Stack direction="row" spacing={0.75} alignItems="center">
                                      <EmailOutlined sx={{ fontSize: 14, color: accentColor }} />
                                      <Typography
                                        component="a"
                                        href={`mailto:${branch.email}`}
                                        sx={{
                                          fontFamily: FONT_STACK,
                                          fontSize: "13px",
                                          color: HEADING_COLOR,
                                          textDecoration: "none",
                                          "&:hover": { textDecoration: "underline" },
                                        }}
                                      >
                                        {branch.email}
                                      </Typography>
                                    </Stack>
                                  )}

                                  {(branch.whatsappContact || branchDirections) && (
                                    <Stack direction="row" spacing={1.5} sx={{ pt: 0.25 }}>
                                      {branch.whatsappContact && (
                                        <Typography
                                          component="a"
                                          href={toWhatsappHref(branch.whatsappContact)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          sx={{
                                            fontFamily: FONT_STACK,
                                            fontSize: "12.5px",
                                            fontWeight: 500,
                                            color: "#15803D",
                                            textDecoration: "none",
                                            "&:hover": { textDecoration: "underline" },
                                          }}
                                        >
                                          WhatsApp
                                        </Typography>
                                      )}
                                      {branchDirections && (
                                        <Typography
                                          component="a"
                                          href={branchDirections}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          sx={{
                                            fontFamily: FONT_STACK,
                                            fontSize: "12.5px",
                                            fontWeight: 500,
                                            color: accentColor,
                                            textDecoration: "none",
                                            "&:hover": { textDecoration: "underline" },
                                          }}
                                        >
                                          Directions →
                                        </Typography>
                                      )}
                                    </Stack>
                                  )}
                                </Stack>
                              </Box>
                            );
                          })}
                        </Box>
                      </Box>
                    )}
                  </Box>
                )}
              </Box>
            </Container>
          </Box>
        )}

        {/* Meet Our Faculty Section */}
        {page.featuringFaculty.length > 0 && (
          <Box
            component="section"
            id="faculty"
            sx={{
              py: { xs: 3.5, md: 5 },
              borderBottom: `1px solid ${BORDER_COLOR}`,
              scrollMarginTop: 64,
            }}
          >
            <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
              <Typography
                component="h2"
                sx={{
                  fontFamily: FONT_STACK,
                  fontSize: { xs: "20px", md: "24px" },
                  fontWeight: 600,
                  color: HEADING_COLOR,
                  mb: 2.5,
                }}
              >
                Meet Our Faculty
              </Typography>

              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "repeat(2, minmax(0, 1fr))",
                    sm: "repeat(3, minmax(0, 240px))",
                    md: "repeat(4, minmax(220px, 250px))",
                  },
                  gap: { xs: 1.5, md: 2.5 },
                  justifyContent: "start",
                }}
              >
                {page.featuringFaculty.map((faculty) => (
                  <FacultyCard key={faculty.teacherId} faculty={faculty} accentColor={accentColor} />
                ))}
              </Box>
            </Container>
          </Box>
        )}

        {/* Photo Gallery Section */}
        {gallery.length > 0 && (
          <Box
            component="section"
            id="gallery"
            sx={{
              py: { xs: 3.5, md: 5 },
              scrollMarginTop: 64,
            }}
          >
            <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
              <Typography
                component="h2"
                sx={{
                  fontFamily: FONT_STACK,
                  fontSize: { xs: "20px", md: "24px" },
                  fontWeight: 600,
                  color: HEADING_COLOR,
                  mb: 2.5,
                }}
              >
                Photo Gallery
              </Typography>

              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: galleryGridCols,
                  maxWidth: galleryMaxWidth,
                  gap: 1.75,
                }}
              >
                {gallery.map((photo, idx) => (
                  <Box
                    key={`${photo.url}-${idx}`}
                    component="button"
                    type="button"
                    onClick={() => openLightbox(gallery, idx)}
                    aria-label={`Open photo ${idx + 1}: ${photo.alt}`}
                    sx={{
                      position: "relative",
                      p: 0,
                      border: `1px solid ${BORDER_COLOR}`,
                      borderRadius: 2,
                      overflow: "hidden",
                      cursor: "pointer",
                      aspectRatio: "4 / 3",
                      bgcolor: "#F8FAFC",
                      "&:hover .gallery-zoom": { opacity: 1 },
                    }}
                  >
                    <Box
                      component="img"
                      src={photo.url}
                      alt={photo.alt}
                      loading="lazy"
                      sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                    <Box
                      className="gallery-zoom"
                      sx={{
                        position: "absolute",
                        inset: 0,
                        bgcolor: "rgba(15, 23, 42, 0.35)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: 0,
                        transition: "opacity 180ms ease",
                      }}
                    >
                      <ZoomInOutlined sx={{ color: "common.white" }} />
                    </Box>
                    {photo.caption && (
                      <Box
                        sx={{
                          position: "absolute",
                          insetInline: 0,
                          bottom: 0,
                          bgcolor: "rgba(15, 23, 42, 0.65)",
                          px: 1.25,
                          py: 0.6,
                        }}
                      >
                        <Typography
                          noWrap
                          sx={{ color: "common.white", fontSize: "12px", fontFamily: FONT_STACK, display: "block" }}
                        >
                          {photo.caption}
                        </Typography>
                      </Box>
                    )}
                  </Box>
                ))}
              </Box>
            </Container>
          </Box>
        )}
      </Box>

      {/* Footer */}
      <Divider />
      <Box component="footer" sx={{ bgcolor: "#FFFFFF", py: 2.25 }}>
        <Container maxWidth={false} sx={{ maxWidth: 1340 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", sm: "center" }}
            spacing={1}
          >
            <Typography sx={{ fontFamily: FONT_STACK, fontSize: "13px", color: MUTED_COLOR }}>
              © {new Date().getFullYear()} {orgName}. All rights reserved.
            </Typography>
            <Typography sx={{ fontFamily: FONT_STACK, fontSize: "12.5px", color: MUTED_COLOR }}>
              Powered by{" "}
              <Link href="/" style={{ color: accentColor, fontWeight: 600, textDecoration: "none" }}>
                EdBook
              </Link>
            </Typography>
          </Stack>
        </Container>
      </Box>

      {/* Mobile Sticky Contact Bar */}
      {!embedded && hasMobileStickyActions && (
        <Paper
          elevation={0}
          sx={{
            display: { xs: "flex", md: "none" },
            position: "fixed",
            bottom: 0,
            insetInline: 0,
            zIndex: 30,
            borderTop: `1px solid ${BORDER_COLOR}`,
            borderRadius: 0,
            bgcolor: "#FFFFFF",
            px: 1.5,
            py: 1,
            gap: 1,
          }}
        >
          {primaryPhone && (
            <Button
              component="a"
              href={toTelHref(primaryPhone)}
              variant="contained"
              size="small"
              fullWidth
              startIcon={<PhoneOutlined />}
              sx={{ fontFamily: FONT_STACK, bgcolor: accentColor }}
            >
              Call
            </Button>
          )}
          {primaryWhatsapp && (
            <Button
              component="a"
              href={toWhatsappHref(primaryWhatsapp)}
              target="_blank"
              rel="noopener noreferrer"
              variant="outlined"
              size="small"
              fullWidth
              startIcon={<ChatOutlined />}
              sx={{ fontFamily: FONT_STACK, borderColor: "#16A34A", color: "#15803D" }}
            >
              WhatsApp
            </Button>
          )}
          {directionsHref && (
            <Button
              component="a"
              href={directionsHref}
              target="_blank"
              rel="noopener noreferrer"
              variant="outlined"
              size="small"
              fullWidth
              startIcon={<DirectionsOutlined />}
              sx={{ fontFamily: FONT_STACK }}
            >
              Directions
            </Button>
          )}
        </Paper>
      )}

      {/* Image Lightbox */}
      <Dialog
        open={Boolean(lightboxState)}
        onClose={closeLightbox}
        maxWidth="lg"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              bgcolor: "#0F172A",
              color: "common.white",
              borderRadius: 2,
              overflow: "hidden",
            },
          },
        }}
      >
        {activeLightboxImage && lightboxState && (
          <Box sx={{ position: "relative", p: { xs: 1.5, sm: 2.5 } }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
              <Typography variant="caption" sx={{ color: "grey.300", fontFamily: FONT_STACK }}>
                {lightboxState.index + 1} / {lightboxState.images.length}
              </Typography>
              <IconButton
                aria-label="Close lightbox"
                onClick={closeLightbox}
                size="small"
                sx={{ color: "common.white" }}
              >
                <CloseOutlined />
              </IconButton>
            </Stack>

            <Box
              sx={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: { xs: 240, sm: 420 },
                maxHeight: "72vh",
              }}
            >
              <Box
                component="img"
                src={activeLightboxImage.url}
                alt={activeLightboxImage.alt}
                sx={{
                  maxWidth: "100%",
                  maxHeight: "70vh",
                  objectFit: "contain",
                  borderRadius: 1,
                }}
              />
              {lightboxState.images.length > 1 && (
                <>
                  <IconButton
                    aria-label="Previous image"
                    onClick={() => stepLightbox(-1)}
                    sx={{
                      position: "absolute",
                      left: 4,
                      bgcolor: "rgba(15, 23, 42, 0.65)",
                      color: "common.white",
                      "&:hover": { bgcolor: "rgba(15, 23, 42, 0.9)" },
                    }}
                  >
                    <ChevronLeftOutlined />
                  </IconButton>
                  <IconButton
                    aria-label="Next image"
                    onClick={() => stepLightbox(1)}
                    sx={{
                      position: "absolute",
                      right: 4,
                      bgcolor: "rgba(15, 23, 42, 0.65)",
                      color: "common.white",
                      "&:hover": { bgcolor: "rgba(15, 23, 42, 0.9)" },
                    }}
                  >
                    <ChevronRightOutlined />
                  </IconButton>
                </>
              )}
            </Box>

            {(activeLightboxImage.caption || activeLightboxImage.alt) && (
              <Typography sx={{ color: "grey.200", textAlign: "center", mt: 1.5, fontSize: "14px", fontFamily: FONT_STACK }}>
                {activeLightboxImage.caption || activeLightboxImage.alt}
              </Typography>
            )}
          </Box>
        )}
      </Dialog>
    </Box>
  );
}
