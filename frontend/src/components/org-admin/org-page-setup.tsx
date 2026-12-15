"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  IconButton,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import CampaignOutlined from "@mui/icons-material/CampaignOutlined";
import CollectionsOutlined from "@mui/icons-material/CollectionsOutlined";
import ContactPhoneOutlined from "@mui/icons-material/ContactPhoneOutlined";
import ContentCopyOutlined from "@mui/icons-material/ContentCopyOutlined";
import DeleteOutlineOutlined from "@mui/icons-material/DeleteOutlineOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import PhotoLibraryOutlined from "@mui/icons-material/PhotoLibraryOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import VisibilityOutlined from "@mui/icons-material/VisibilityOutlined";
import { ImageUpload } from "@/components/common/image-upload";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { useRegisterUnsavedChanges } from "@/lib/active-context";
import {
  AddressFields,
  buildContentTextPayload,
  ContactDetailsFields,
  extractAnnouncementItem,
  extractContentHtml,
  extractImageUrl,
  isAllowedSocialMediaUrl,
  isValidAnnouncementLink,
  MultiImagePicker,
  serializeAnnouncements,
  toDefaultStub,
  WebsiteLinkField,
  type AddressFormValues,
  type AnnouncementFormItem,
  type FacultyFormItem,
  type UploadedGalleryItem,
} from "@/components/org-admin/org-page-shared";

const RichTextEditor = dynamic(
  () => import("@/components/common/rich-text-editor").then((mod) => mod.RichTextEditor),
  { loading: () => <PanelLoading padding={3} /> },
);
const PublicOrgPage = dynamic(
  () => import("@/components/pages/public-org-page").then((mod) => mod.PublicOrgPage),
  { loading: () => <PanelLoading padding={6} /> },
);
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { SITE_URL } from "@/lib/seo";
import type {
  Branch,
  CheckOrgPageStubResponse,
  OrgPage,
  OrgPageContactDetail,
  Organisation,
  Staff,
} from "@/types/domain";

type WebsiteSectionKey =
  | "cover"
  | "about"
  | "announcements"
  | "teachers"
  | "gallery"
  | "branches"
  | "contact"
  | "settings";

interface SectionMeta {
  key: WebsiteSectionKey;
  title: string;
  description: string;
  icon: ReactElement;
}

const SECTIONS: SectionMeta[] = [
  {
    key: "cover",
    title: "Cover Photos",
    description: "Main banner photos shown at the top of your website.",
    icon: <CollectionsOutlined />,
  },
  {
    key: "about",
    title: "About Our Institute",
    description: "Tell families and students about your mission and programs.",
    icon: <DescriptionOutlined />,
  },
  {
    key: "announcements",
    title: "Announcements",
    description: "Share admissions updates, notices, and important links.",
    icon: <CampaignOutlined />,
  },
  {
    key: "teachers",
    title: "Our Teachers",
    description: "Highlight key teachers and faculty members.",
    icon: <GroupsOutlined />,
  },
  {
    key: "gallery",
    title: "Photo Gallery",
    description: "Showcase campus, classroom, and event photos.",
    icon: <PhotoLibraryOutlined />,
  },
  {
    key: "branches",
    title: "Branches",
    description: "Choose which branches appear on your public website.",
    icon: <ApartmentOutlined />,
  },
  {
    key: "contact",
    title: "Contact & Location",
    description: "Phone, WhatsApp, email, address, Google Maps, and social links.",
    icon: <ContactPhoneOutlined />,
  },
  {
    key: "settings",
    title: "Website Settings",
    description: "Change your public website link.",
    icon: <SettingsOutlined />,
  },
];

function serializeBanners(items: UploadedGalleryItem[]) {
  return items.map((b) => {
    const fx = b.focalX ?? 50;
    const fy = b.focalY ?? 50;
    return fx === 50 && fy === 50 ? b.key : { url: b.key, focalX: fx, focalY: fy };
  });
}

function serializeContacts(items: OrgPageContactDetail[]) {
  return items
    .map((c) => ({
      ...(c.whatsappContact?.trim() ? { whatsappContact: c.whatsappContact.trim() } : {}),
      ...(c.phoneNumber?.trim() ? { phoneNumber: c.phoneNumber.trim() } : {}),
      ...(c.email?.trim() ? { email: c.email.trim() } : {}),
    }))
    .filter((c) => Object.keys(c).length > 0);
}

function serializeAddress(addr: AddressFormValues): Record<string, string> | null {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(addr)) {
    if (v.trim()) cleaned[k] = v.trim();
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

export function OrgPageSetup({ orgId }: { orgId: string }): ReactElement {
  const [baseUrl] = useState(() =>
    !process.env.NEXT_PUBLIC_SITE_URL && typeof window !== "undefined"
      ? window.location.origin.replace(/\/+$/, "")
      : SITE_URL,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [existingPage, setExistingPage] = useState<OrgPage | null>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);

  // Lazy-loaded supporting data
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchesError, setBranchesError] = useState<string | null>(null);

  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);

  // Active section or creation wizard
  const [activeSection, setActiveSection] = useState<WebsiteSectionKey | null>(null);
  const [createStep, setCreateStep] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Form state
  const [stub, setStub] = useState("");
  const [stubTouched, setStubTouched] = useState(false);
  const [stubChecking, setStubChecking] = useState(false);
  const [stubCheck, setStubCheck] = useState<CheckOrgPageStubResponse | null>(null);
  const [stubCheckError, setStubCheckError] = useState<string | null>(null);
  const stubCheckSeqRef = useRef(0);

  const [bannerImages, setBannerImages] = useState<UploadedGalleryItem[]>([]);
  const [albumImages, setAlbumImages] = useState<UploadedGalleryItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementFormItem[]>([]);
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

  const [baseline, setBaseline] = useState<Record<string, unknown> | null>(null);
  const [activeUploads, setActiveUploads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      setLoading(true);
      setLoadError(null);
      try {
        const orgData = await api<Organisation>("organisations/current");
        if (!active) return;
        setOrganisation(orgData);
        if (!stubTouched && orgData.name) {
          setStub(toDefaultStub(orgData.name));
        }
        try {
          const page = await api<OrgPage>("organisations/org-page");
          if (active) setExistingPage(page);
        } catch (pageErr: unknown) {
          const msg = extractErrorMessage(pageErr, "");
          if (!msg.toLowerCase().includes("not found")) {
            if (active) setLoadError(msg || "Could not load your website.");
          }
        }
      } catch (reason: unknown) {
        if (active) setLoadError(extractErrorMessage(reason, "Could not load institute details."));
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

  const loadBranches = useCallback(async (): Promise<void> => {
    setBranchesLoading(true);
    setBranchesError(null);
    try {
      const data = await readApi<Branch[]>("organisations/branches", 30_000);
      setBranches(data);
    } catch (reason: unknown) {
      setBranchesError(extractErrorMessage(reason, "Could not load branches."));
    } finally {
      setBranchesLoading(false);
    }
  }, []);

  const loadStaff = useCallback(async (): Promise<void> => {
    setStaffLoading(true);
    setStaffError(null);
    try {
      const data = await readApi<Staff[]>("organisations/staff", 30_000);
      setStaff(data);
    } catch (reason: unknown) {
      setStaffError(extractErrorMessage(reason, "Could not load teachers and staff."));
    } finally {
      setStaffLoading(false);
    }
  }, []);

  // Stub availability check (only when creating or editing Website Settings)
  const shouldCheckStub = (!existingPage && createStep === 0) || activeSection === "settings";
  useEffect(() => {
    if (!shouldCheckStub) return;
    const trimmed = stub.trim();
    if (!trimmed || (existingPage && trimmed === existingPage.stub)) {
      return;
    }

    const requestSeq = ++stubCheckSeqRef.current;
    let active = true;
    const timer = setTimeout(() => {
      setStubChecking(true);
      setStubCheckError(null);
      void api<CheckOrgPageStubResponse>(
        `organisations/org-page/check-stub?stub=${encodeURIComponent(trimmed)}`,
      )
        .then((res) => {
          if (active && stubCheckSeqRef.current === requestSeq) {
            setStubCheck(res);
          }
        })
        .catch((reason: unknown) => {
          if (active && stubCheckSeqRef.current === requestSeq) {
            setStubCheckError(extractErrorMessage(reason, "Could not verify website link."));
          }
        })
        .finally(() => {
          if (active && stubCheckSeqRef.current === requestSeq) {
            setStubChecking(false);
          }
        });
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [stub, shouldCheckStub, existingPage]);

  const trimmedStubValue = stub.trim();
  const effectiveStubCheck =
    !trimmedStubValue || (existingPage && trimmedStubValue === existingPage.stub) ? null : stubCheck;
  const effectiveStubCheckError =
    !trimmedStubValue || (existingPage && trimmedStubValue === existingPage.stub) ? null : stubCheckError;

  const hydrateFromPage = useCallback((page: OrgPage): void => {
    const addr = (page.address ?? {}) as Record<string, unknown>;
    setStub(page.stub);
    setStubTouched(true);
    setStubCheck(null);
    setStubCheckError(null);

    const nextBanners = page.bannerImages.map((item) => {
      const url = extractImageUrl(item);
      const focalX = typeof item === "object" && typeof item.focalX === "number" ? item.focalX : 50;
      const focalY = typeof item === "object" && typeof item.focalY === "number" ? item.focalY : 50;
      return { key: url, previewUrl: url, focalX, focalY };
    });
    setBannerImages(nextBanners);

    const nextAlbums = page.albumImages.map((item) => {
      const url = extractImageUrl(item);
      return { key: url, previewUrl: url };
    });
    setAlbumImages(nextAlbums);

    const parsedAnnouncements = page.announcements
      .map(extractAnnouncementItem)
      .filter((item) => item.text.trim().length > 0);
    setAnnouncements(parsedAnnouncements);

    const nextContacts = page.contactDetails.length
      ? page.contactDetails.map((c) => ({
          whatsappContact: c.whatsappContact ?? "",
          phoneNumber: c.phoneNumber ?? "",
          email: c.email ?? "",
        }))
      : [{ whatsappContact: "", phoneNumber: "", email: "" }];
    setContactDetails(nextContacts);

    const nextSocial = page.socialMedia.length ? page.socialMedia : [""];
    setSocialMedia(nextSocial);

    const initialHtml = extractContentHtml(page.contentText);
    setContentBody(initialHtml);

    const nextFaculty = page.featuringFaculty.map((f) => ({
      teacherId: f.teacherId,
      name: f.name,
      detail: f.detail ?? "",
      image: f.image ?? null,
      imagePreview: f.image ?? null,
    }));
    setFacultyList(nextFaculty);

    setGoogleLocation(page.googleLocation ?? "");
    setSelectedBranchIds(page.branches.map((b) => b.branchId));

    const nextAddress: AddressFormValues = {
      line1: typeof addr.line1 === "string" ? addr.line1 : "",
      city: typeof addr.city === "string" ? addr.city : "",
      state: typeof addr.state === "string" ? addr.state : "",
      postalCode: typeof addr.postalCode === "string" ? addr.postalCode : "",
      country: typeof addr.country === "string" ? addr.country : "",
    };
    setAddress(nextAddress);

    setBaseline({
      stub: page.stub,
      bannerImages: serializeBanners(nextBanners),
      albumImages: nextAlbums.map((a) => a.key),
      announcements: serializeAnnouncements(parsedAnnouncements),
      contactDetails: serializeContacts(nextContacts),
      socialMedia: nextSocial.map((s) => s.trim()).filter(Boolean),
      contentText: buildContentTextPayload(initialHtml),
      featuringFaculty: nextFaculty.map((f) => ({
        teacherId: f.teacherId,
        name: f.name.trim(),
        ...(f.detail.trim() ? { detail: f.detail.trim() } : {}),
        ...(f.image ? { image: f.image } : {}),
      })),
      googleLocation: page.googleLocation?.trim() || null,
      branches: page.branches.map((b) => ({
        branchId: b.branchId,
        ...(b.address ? { address: b.address } : {}),
      })),
      address: serializeAddress(nextAddress),
    });
  }, []);

  const openSection = (sectionKey: WebsiteSectionKey): void => {
    if (!existingPage) return;
    hydrateFromPage(existingPage);
    setSubmitError(null);
    setActiveSection(sectionKey);
    if (sectionKey === "branches" && !branches && !branchesLoading) {
      void loadBranches();
    }
    if (sectionKey === "teachers" && !staff && !staffLoading) {
      void loadStaff();
    }
  };

  const currentSectionPayload = useMemo((): Record<string, unknown> => {
    if (!activeSection) return {};
    switch (activeSection) {
      case "cover":
        return { bannerImages: serializeBanners(bannerImages) };
      case "about":
        return { contentText: buildContentTextPayload(contentBody) };
      case "announcements":
        return { announcements: serializeAnnouncements(announcements) };
      case "teachers":
        return {
          featuringFaculty: facultyList
            .filter((f) => f.teacherId && f.name.trim())
            .map((f) => ({
              teacherId: f.teacherId,
              name: f.name.trim(),
              ...(f.detail.trim() ? { detail: f.detail.trim() } : {}),
              ...(f.image ? { image: f.image } : {}),
            })),
        };
      case "gallery":
        return { albumImages: albumImages.map((a) => a.key) };
      case "branches": {
        if (!branches) return {};
        return {
          branches: branches
            .filter((b) => selectedBranchIds.includes(b.id))
            .map((b) => ({
              branchId: b.id,
              ...(b.address ? { address: b.address } : {}),
            })),
        };
      }
      case "contact":
        return {
          contactDetails: serializeContacts(contactDetails),
          socialMedia: socialMedia.map((s) => s.trim()).filter(Boolean),
          googleLocation: googleLocation.trim() || null,
          address: serializeAddress(address),
        };
      case "settings":
        return { stub: stub.trim() };
    }
  }, [
    activeSection,
    address,
    albumImages,
    announcements,
    bannerImages,
    branches,
    contactDetails,
    contentBody,
    facultyList,
    googleLocation,
    selectedBranchIds,
    socialMedia,
    stub,
  ]);

  const isSectionDirty = useMemo(() => {
    if (!existingPage || !activeSection || !baseline) return false;
    if (activeSection === "branches" && !branches) return false;
    for (const [key, value] of Object.entries(currentSectionPayload)) {
      if (JSON.stringify(value) !== JSON.stringify(baseline[key])) {
        return true;
      }
    }
    return false;
  }, [existingPage, activeSection, branches, currentSectionPayload, baseline]);

  useRegisterUnsavedChanges(isSectionDirty || (!existingPage && stubTouched && Boolean(stub.trim())), "website setup");

  useEffect(() => {
    if (!isSectionDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isSectionDirty]);

  function handleUploadingChange(delta: boolean): void {
    setActiveUploads((count) => Math.max(0, count + (delta ? 1 : -1)));
  }

  function toggleBranch(branchId: string): void {
    setSelectedBranchIds((prev) =>
      prev.includes(branchId) ? prev.filter((id) => id !== branchId) : [...prev, branchId],
    );
  }

  function requestLeaveSection(): void {
    if (isSectionDirty) {
      setConfirmDiscardOpen(true);
    } else {
      setActiveSection(null);
      setSubmitError(null);
    }
  }

  async function handleSaveSection(): Promise<void> {
    if (!existingPage || !activeSection) return;
    setSubmitError(null);

    if (activeSection === "settings") {
      const trimmedStub = stub.trim();
      if (!trimmedStub) {
        setSubmitError("Please enter a website link.");
        return;
      }
      if (effectiveStubCheck && !effectiveStubCheck.available) {
        setSubmitError("That website link is already taken. Please choose another.");
        return;
      }
    }

    if (activeSection === "announcements") {
      const invalidLink = announcements.find(
        (a) => a.text.trim() && a.link.trim() && !isValidAnnouncementLink(a.link),
      );
      if (invalidLink) {
        setSubmitError("Announcement links must start with https://, http://, or /.");
        return;
      }
    }

    if (activeSection === "contact") {
      const invalidSocial = socialMedia.find((s) => s.trim() && !isAllowedSocialMediaUrl(s));
      if (invalidSocial) {
        setSubmitError("Only Facebook, LinkedIn, and Instagram links are allowed.");
        return;
      }
    }

    if (activeSection === "branches" && branchesError) {
      setSubmitError("Branches could not be loaded. Please retry before saving branch visibility.");
      return;
    }

    const diffPayload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(currentSectionPayload)) {
      if (JSON.stringify(value) !== JSON.stringify(baseline?.[key])) {
        diffPayload[key] = value;
      }
    }

    if (Object.keys(diffPayload).length === 0) {
      setActiveSection(null);
      setNotice("No changes to save.");
      return;
    }

    setSaving(true);
    try {
      const saved = await api<OrgPage>("organisations/org-page/update", {
        method: "PUT",
        body: JSON.stringify(diffPayload),
      });
      setExistingPage(saved);
      hydrateFromPage(saved);
      setActiveSection(null);
      setNotice("Website updated.");
    } catch (reason: unknown) {
      setSubmitError(extractErrorMessage(reason, "Could not update your website."));
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateWebsite(): Promise<void> {
    setSubmitError(null);
    const trimmedStub = stub.trim();
    if (!trimmedStub) {
      setSubmitError("Please enter a unique website link.");
      return;
    }
    if (stubCheck && !stubCheck.available) {
      setSubmitError("That website link is already taken. Please choose another.");
      return;
    }
    const invalidSocial = socialMedia.find((s) => s.trim() && !isAllowedSocialMediaUrl(s));
    if (invalidSocial) {
      setSubmitError("Only Facebook, LinkedIn, and Instagram links are allowed.");
      return;
    }

    const payload: Record<string, unknown> = {
      stub: trimmedStub,
      bannerImages: serializeBanners(bannerImages),
      albumImages: [],
      announcements: [],
      contactDetails: serializeContacts(contactDetails),
      socialMedia: socialMedia.map((s) => s.trim()).filter(Boolean),
      contentText: buildContentTextPayload(contentBody),
      featuringFaculty: [],
      googleLocation: googleLocation.trim() || null,
      branches: [],
      address: serializeAddress(address),
    };

    setSaving(true);
    try {
      const created = await api<OrgPage>("organisations/org-page/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setExistingPage(created);
      setNotice("Your website is live!");
    } catch (reason: unknown) {
      setSubmitError(extractErrorMessage(reason, "Could not create your website."));
    } finally {
      setSaving(false);
    }
  }

  const draftPreviewPage = useMemo((): OrgPage => {
    const base: OrgPage = existingPage ?? {
      id: "preview",
      orgId,
      stub: stub.trim() || "preview",
      organisation: organisation
        ? {
            name: organisation.name,
            type: organisation.type,
            tagline: organisation.tagline,
            logo: organisation.logoUrl ?? organisation.logo ?? null,
          }
        : undefined,
      bannerImages: [],
      albumImages: [],
      announcements: [],
      contactDetails: [],
      socialMedia: [],
      contentText: null,
      featuringFaculty: [],
      googleLocation: null,
      branches: [],
      address: null,
      status: 1,
      createdAt: "",
      updatedAt: "",
    };
    if (!existingPage) {
      return {
        ...base,
        stub: stub.trim() || "preview",
        bannerImages: serializeBanners(bannerImages),
        contentText: buildContentTextPayload(contentBody),
        contactDetails: serializeContacts(contactDetails),
        socialMedia: socialMedia.map((s) => s.trim()).filter(Boolean),
        googleLocation: googleLocation.trim() || null,
        address: serializeAddress(address),
      };
    }
    return base;
  }, [
    existingPage,
    orgId,
    stub,
    organisation,
    bannerImages,
    contentBody,
    contactDetails,
    socialMedia,
    googleLocation,
    address,
  ]);

  const handleCopyLink = async (): Promise<void> => {
    if (!existingPage) return;
    const url = `${baseUrl}/${existingPage.stub}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Website link copied.");
    } catch {
      setNotice(`Website link: ${url}`);
    }
  };

  if (loading) {
    return <PanelLoading />;
  }

  if (loadError) {
    return (
      <Stack spacing={3}>
        <PageHeader title="My Website" subtitle={organisation?.name ?? "Public website"} />
        <Alert severity="error">{loadError}</Alert>
      </Stack>
    );
  }

  // 1. Website Management Home (saved website exists, no section open)
  if (existingPage && !activeSection) {
    const publicUrl = `${baseUrl}/${existingPage.stub}`;
    const sectionCounts: Record<WebsiteSectionKey, string> = {
      cover: `${existingPage.bannerImages.length} ${existingPage.bannerImages.length === 1 ? "photo" : "photos"}`,
      about: existingPage.contentText ? "Added" : "Not added yet",
      announcements: `${existingPage.announcements.length} ${existingPage.announcements.length === 1 ? "notice" : "notices"}`,
      teachers: `${existingPage.featuringFaculty.length} ${existingPage.featuringFaculty.length === 1 ? "teacher" : "teachers"}`,
      gallery: `${existingPage.albumImages.length} ${existingPage.albumImages.length === 1 ? "photo" : "photos"}`,
      branches: `${existingPage.branches.length} ${existingPage.branches.length === 1 ? "branch" : "branches"} shown`,
      contact: existingPage.contactDetails.length > 0 || existingPage.address ? "Added" : "Not added yet",
      settings: `/${existingPage.stub}`,
    };

    return (
      <Stack spacing={3}>
        <PageHeader
          title="My Website"
          subtitle={organisation?.name ?? "Manage your institute's public website"}
        />

        <Paper
          variant="outlined"
          sx={{
            p: { xs: 2.5, md: 3 },
            borderRadius: "12px",
            borderLeft: "4px solid",
            borderLeftColor: "success.main",
          }}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            justifyContent="space-between"
            alignItems={{ xs: "flex-start", md: "center" }}
            spacing={2}
          >
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
                <Chip size="small" icon={<PublicOutlined />} label="Website Live" color="success" />
              </Stack>
              <Typography variant="h6" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>
                {publicUrl}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                Anyone with this link can view your institute&apos;s public website.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Button
                variant="contained"
                size="small"
                startIcon={<OpenInNewOutlined />}
                component="a"
                href={`/${existingPage.stub}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View Website
              </Button>
              <Button
                variant="outlined"
                size="small"
                startIcon={<ContentCopyOutlined />}
                onClick={() => void handleCopyLink()}
              >
                Copy Link
              </Button>
              <Button
                variant="outlined"
                size="small"
                startIcon={<VisibilityOutlined />}
                onClick={() => setPreviewOpen(true)}
              >
                Preview Website
              </Button>
            </Stack>
          </Stack>
        </Paper>

        <Box>
          <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
            Edit Website Sections
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Choose a section to update. Your other website sections will remain untouched.
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(4, 1fr)" },
              gap: 2,
            }}
          >
            {SECTIONS.map((meta) => (
              <Paper
                key={meta.key}
                variant="outlined"
                sx={{
                  p: 2.25,
                  borderRadius: "12px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 1.5,
                }}
              >
                <Box>
                  <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1 }}>
                    <Box
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: "8px",
                        display: "grid",
                        placeItems: "center",
                        bgcolor: "primary.light",
                        color: "primary.dark",
                        flexShrink: 0,
                      }}
                    >
                      {meta.icon}
                    </Box>
                    <Typography variant="subtitle1" fontWeight={700}>
                      {meta.title}
                    </Typography>
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {meta.description}
                  </Typography>
                </Box>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ pt: 0.5 }}>
                  <Typography variant="caption" color="text.secondary" fontWeight={600}>
                    {sectionCounts[meta.key]}
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<EditOutlined />}
                    onClick={() => openSection(meta.key)}
                  >
                    Edit
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Box>
        </Box>

        <Dialog open={previewOpen} onClose={() => setPreviewOpen(false)} fullWidth maxWidth="lg">
          <DialogTitle>Website Preview</DialogTitle>
          <DialogContent dividers sx={{ p: 0, bgcolor: "#FFFFFF" }}>
            <PublicOrgPage page={existingPage} embedded />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPreviewOpen(false)}>Close</Button>
          </DialogActions>
        </Dialog>

        <Snackbar
          open={Boolean(notice)}
          autoHideDuration={3500}
          onClose={() => setNotice("")}
          message={notice}
        />
      </Stack>
    );
  }

  // 2. Focused Section Editor (editing one section of an existing website)
  if (existingPage && activeSection) {
    const meta = SECTIONS.find((s) => s.key === activeSection)!;
    const saveDisabled =
      saving ||
      activeUploads > 0 ||
      (activeSection === "settings" && (stubChecking || Boolean(effectiveStubCheck && !effectiveStubCheck.available))) ||
      (activeSection === "branches" && (branchesLoading || Boolean(branchesError)));

    return (
      <Stack spacing={3}>
        <PageHeader
          title={meta.title}
          subtitle={meta.description}
          action={
            <Button
              variant="outlined"
              startIcon={<ArrowBackOutlined />}
              onClick={requestLeaveSection}
              disabled={saving}
            >
              Back to My Website
            </Button>
          }
        />

        {submitError && <Alert severity="error">{submitError}</Alert>}

        <Paper variant="outlined" sx={{ p: { xs: 2.5, md: 3 }, borderRadius: "12px" }}>
          <Stack spacing={3}>
            {activeSection === "cover" && (
              <MultiImagePicker
                label="Cover Photos"
                helperText="Photo uploaded. Drag each photo to choose which part appears in the banner."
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
            )}

            {activeSection === "about" && (
              <RichTextEditor
                label="About Our Institute"
                value={contentBody}
                disabled={saving}
                onChange={setContentBody}
                placeholder="Describe your school or coaching institute, mission, programs, and highlights..."
              />
            )}

            {activeSection === "announcements" && (
              <Box>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="subtitle1" fontWeight={700}>
                    Announcements
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddOutlined />}
                    onClick={() => setAnnouncements((prev) => [...prev, { text: "", link: "" }])}
                  >
                    Add announcement
                  </Button>
                </Stack>
                {announcements.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No announcements added yet. Click &ldquo;Add announcement&rdquo; to publish one.
                  </Typography>
                ) : (
                  <Stack spacing={1.5}>
                    {announcements.map((item, index) => {
                      const linkInvalid = Boolean(item.link.trim() && !isValidAnnouncementLink(item.link));
                      return (
                        <Stack
                          key={index}
                          direction={{ xs: "column", md: "row" }}
                          spacing={1}
                          alignItems={{ xs: "stretch", md: "flex-start" }}
                        >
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
            )}

            {activeSection === "teachers" && (
              <Box>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="subtitle1" fontWeight={700}>
                    Our Teachers
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddOutlined />}
                    disabled={staffLoading || Boolean(staffError)}
                    onClick={() =>
                      setFacultyList((prev) => [
                        ...prev,
                        { teacherId: "", name: "", detail: "", image: null, imagePreview: null },
                      ])
                    }
                  >
                    Add teacher
                  </Button>
                </Stack>

                {staffLoading ? (
                  <PanelLoading padding={4} />
                ) : staffError ? (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" size="small" onClick={() => void loadStaff()}>
                        Retry
                      </Button>
                    }
                  >
                    {staffError}
                  </Alert>
                ) : facultyList.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    Highlight key teachers on your public website. Click &ldquo;Add teacher&rdquo; to begin.
                  </Typography>
                ) : (
                  <Stack spacing={2}>
                    {facultyList.map((faculty, index) => (
                      <Paper key={index} variant="outlined" sx={{ p: 2, borderRadius: "10px" }}>
                        <Stack spacing={2}>
                          <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems="center">
                            <TextField
                              select
                              fullWidth
                              size="small"
                              label="Select teacher or staff member"
                              value={faculty.teacherId}
                              onChange={(e) => {
                                const selected = (staff ?? []).find((s) => s.userId === e.target.value);
                                setFacultyList((prev) =>
                                  prev.map((item, i) =>
                                    i === index
                                      ? {
                                          ...item,
                                          teacherId: e.target.value,
                                          name: selected
                                            ? `${selected.firstName} ${selected.lastName}`
                                            : item.name,
                                          detail:
                                            selected?.designation && !item.detail
                                              ? selected.designation
                                              : item.detail,
                                        }
                                      : item,
                                  ),
                                );
                              }}
                            >
                              {(staff ?? []).map((member) => (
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
                              aria-label="Remove teacher"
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
                            label="Teacher photo"
                            entityType="org_page"
                            entityId={orgId}
                            value={faculty.image}
                            imageUrl={faculty.imagePreview}
                            fallbackText={faculty.name?.[0] ?? "T"}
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
            )}

            {activeSection === "gallery" && (
              <MultiImagePicker
                label="Photo Gallery"
                helperText="Campus, events, or classroom gallery photos."
                items={albumImages}
                orgId={orgId}
                disabled={saving}
                onAdd={(item) => setAlbumImages((prev) => [...prev, item])}
                onRemove={(key) => setAlbumImages((prev) => prev.filter((item) => item.key !== key))}
                onUploadingChange={handleUploadingChange}
              />
            )}

            {activeSection === "branches" && (
              <Box>
                <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
                  Branches shown on your website
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Click a branch to show or hide it on your public website.
                </Typography>

                {branchesLoading ? (
                  <PanelLoading padding={4} />
                ) : branchesError ? (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" size="small" onClick={() => void loadBranches()}>
                        Retry
                      </Button>
                    }
                  >
                    {branchesError}
                  </Alert>
                ) : !branches || branches.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No branches have been created yet.
                  </Typography>
                ) : (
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
                )}
              </Box>
            )}

            {activeSection === "contact" && (
              <Stack spacing={3}>
                <ContactDetailsFields items={contactDetails} onChange={setContactDetails} />

                <Divider />

                <Box>
                  <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1.5 }}>
                    Address &amp; Google Maps Link
                  </Typography>
                  <Stack spacing={2}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Google Maps Link"
                      placeholder="https://maps.google.com/?q=..."
                      value={googleLocation}
                      onChange={(e) => setGoogleLocation(e.target.value)}
                    />
                    <AddressFields address={address} onChange={setAddress} />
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
                        Facebook, LinkedIn, and Instagram links are supported.
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="outlined"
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
              </Stack>
            )}

            {activeSection === "settings" && (
              <Box>
                <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
                  Website Link
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Changing your website link will update the public address for your institute.
                </Typography>
                <WebsiteLinkField
                  baseUrl={baseUrl}
                  stub={stub}
                  stubChecking={stubChecking}
                  stubCheck={effectiveStubCheck}
                  stubCheckError={effectiveStubCheckError}
                  onChange={(value) => {
                    setStubTouched(true);
                    setStub(value);
                  }}
                />
              </Box>
            )}

            <Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ pt: 1 }}>
              <Button variant="outlined" onClick={requestLeaveSection} disabled={saving}>
                Cancel
              </Button>
              <Button
                variant="contained"
                disabled={saveDisabled}
                onClick={() => void handleSaveSection()}
              >
                {saving ? "Saving…" : "Save Changes"}
              </Button>
            </Stack>
          </Stack>
        </Paper>

        <Dialog
          open={confirmDiscardOpen}
          onClose={() => setConfirmDiscardOpen(false)}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Discard unsaved changes?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              You have unsaved changes in {meta.title}. If you leave now, your changes will be lost.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmDiscardOpen(false)}>Keep editing</Button>
            <Button
              color="error"
              variant="contained"
              onClick={() => {
                setConfirmDiscardOpen(false);
                setActiveSection(null);
                setSubmitError(null);
              }}
            >
              Discard changes
            </Button>
          </DialogActions>
        </Dialog>
      </Stack>
    );
  }

  // 3. Lightweight Guided Website Creation (no website exists yet)
  const steps = ["Website Link (Required)", "About & Cover Photos (Optional)", "Contact & Location (Optional)"];
  const canCreate =
    Boolean(stub.trim()) &&
    activeUploads === 0 &&
    !stubChecking &&
    !(effectiveStubCheck && !effectiveStubCheck.available);

  return (
    <Stack spacing={3}>
      <PageHeader
        title="My Website"
        subtitle={`Create a public website for ${organisation?.name ?? "your institute"}. Only the website link is required to get started.`}
        action={
          <Button
            variant="outlined"
            startIcon={<VisibilityOutlined />}
            onClick={() => setPreviewOpen(true)}
            disabled={!stub.trim()}
          >
            Preview Website
          </Button>
        }
      />

      {submitError && <Alert severity="error">{submitError}</Alert>}

      <Paper variant="outlined" sx={{ p: { xs: 2.5, md: 3 }, borderRadius: "12px" }}>
        <Stepper activeStep={createStep} alternativeLabel sx={{ mb: 3 }}>
          {steps.map((label, index) => (
            <Step key={label} completed={createStep > index}>
              <StepLabel onClick={() => setCreateStep(index)} sx={{ cursor: "pointer" }}>
                {label}
              </StepLabel>
            </Step>
          ))}
        </Stepper>

        {createStep === 0 && (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>
                Choose your Website Link
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                This is the public address parents and students will use to visit your website.
              </Typography>
              <WebsiteLinkField
                baseUrl={baseUrl}
                stub={stub}
                stubChecking={stubChecking}
                stubCheck={effectiveStubCheck}
                stubCheckError={effectiveStubCheckError}
                onChange={(value) => {
                  setStubTouched(true);
                  setStub(value);
                }}
              />
            </Box>
          </Stack>
        )}

        {createStep === 1 && (
          <Stack spacing={3}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>
                About &amp; Cover Photos (Optional)
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                You can fill this in now or complete it later from My Website.
              </Typography>
              <MultiImagePicker
                label="Cover Photos"
                helperText="Photo uploaded. Drag each photo to choose which part appears in the banner."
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
            </Box>
            <Divider />
            <RichTextEditor
              label="About Our Institute"
              value={contentBody}
              disabled={saving}
              onChange={setContentBody}
              placeholder="Describe your school or coaching institute, mission, programs, and highlights..."
            />
          </Stack>
        )}

        {createStep === 2 && (
          <Stack spacing={3}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>
                Contact &amp; Location (Optional)
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Add phone numbers, email, and address so families can reach you. You can also add this later.
              </Typography>
              <Stack spacing={2}>
                <ContactDetailsFields items={contactDetails} allowMultiple={false} onChange={setContactDetails} />
                <TextField
                  fullWidth
                  size="small"
                  label="Google Maps Link"
                  placeholder="https://maps.google.com/?q=..."
                  value={googleLocation}
                  onChange={(e) => setGoogleLocation(e.target.value)}
                />
                <AddressFields address={address} includePostalAndCountry={false} onChange={setAddress} />
              </Stack>
            </Box>
          </Stack>
        )}

        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, pt: 2, borderTop: "1px solid", borderColor: "divider" }}>
          <Button
            variant="outlined"
            disabled={createStep === 0 || saving}
            onClick={() => setCreateStep((s) => Math.max(0, s - 1))}
          >
            Back
          </Button>
          <Stack direction="row" spacing={1.5}>
            {createStep < steps.length - 1 ? (
              <>
                <Button
                  variant="outlined"
                  disabled={!canCreate || saving}
                  onClick={() => void handleCreateWebsite()}
                >
                  {saving ? "Creating…" : "Create Website Now"}
                </Button>
                <Button
                  variant="contained"
                  disabled={createStep === 0 && !stub.trim()}
                  onClick={() => setCreateStep((s) => Math.min(steps.length - 1, s + 1))}
                >
                  Next
                </Button>
              </>
            ) : (
              <Button
                variant="contained"
                disabled={!canCreate || saving}
                onClick={() => void handleCreateWebsite()}
              >
                {saving ? "Creating…" : "Create Website"}
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>

      <Dialog open={previewOpen} onClose={() => setPreviewOpen(false)} fullWidth maxWidth="lg">
        <DialogTitle>Website Preview</DialogTitle>
        <DialogContent dividers sx={{ p: 0, bgcolor: "#FFFFFF" }}>
          <PublicOrgPage page={draftPreviewPage} embedded />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreviewOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={3500}
        onClose={() => setNotice("")}
        message={notice}
      />
    </Stack>
  );
}
