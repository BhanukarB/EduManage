"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  InputAdornment,
  List,
  ListItem,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TablePagination,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import PersonAddOutlined from "@mui/icons-material/PersonAddOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import SearchOutlined from "@mui/icons-material/SearchOutlined";
import SupervisorAccountOutlined from "@mui/icons-material/SupervisorAccountOutlined";
import { PanelLoading } from "@/components/common/panel-loading";
import { ImageUpload } from "@/components/common/image-upload";
import { BranchFormDialog, type BranchFormValues } from "@/components/branch/branch-form-dialog";
import { StaffListRow } from "@/components/common/staff-list-row";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { StatusChip } from "@/components/common/status-chip";
import { GettingStartedGuide } from "@/components/org-admin/getting-started-guide";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { orgTypeLabel, permissionLabel } from "@/lib/formatters";
import { useActiveContextQuery, withQueryParam } from "@/lib/active-context";
import { updateStaffMember, type StaffChanges } from "@/features/staff/staff-api";
import type { AddStaffForm, ExistingStaffAssignment } from "@/features/staff/add-staff-dialog";
import type { Branch, Organisation, Role, Staff } from "@/types/domain";

const ManageRolesDialog = dynamic(() =>
  import("@/features/staff/manage-roles-dialog").then((mod) => mod.ManageRolesDialog),
);
const AddStaffDialog = dynamic(() =>
  import("@/features/staff/add-staff-dialog").then((mod) => mod.AddStaffDialog),
);

type OrganisationOverview = Organisation & { branchCount: number; staffCount: number };

interface OrganisationFormValues {
  name: string;
  tagline: string;
  type: number;
  emailId: string;
  phoneNumber: string;
  logo: string | null;
  logoUrl: string | null;
}

type StaffDialogIntent = "staff" | "teacher" | "manager";

const emptyBranchForm = (type = 1): BranchFormValues => ({
  branchName: "",
  branchCode: "",
  type,
  emailId: "",
  phoneNumber: "",
  logo: null,
  logoUrl: null,
});

export function OrganisationAdminDashboard({
  orgId,
  section,
}: {
  orgId: string;
  section: "Dashboard" | "Branches" | "Members";
}): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contextQuery = useActiveContextQuery();
  const actionParam = searchParams.get("action");

  const [organisation, setOrganisation] = useState<OrganisationOverview | null>(null);
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [branchRoles, setBranchRoles] = useState<Role[] | null>(null);

  // Paginated staff state for Teachers & Staff section
  const [staff, setStaff] = useState<Staff[]>([]);
  const [staffTotal, setStaffTotal] = useState(0);
  const [staffPage, setStaffPage] = useState(0);
  const [staffPageSize, setStaffPageSize] = useState(10);
  const [staffBranchFilter, setStaffBranchFilter] = useState("");
  const [staffRoleFilter, setStaffRoleFilter] = useState("");
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffRevision, setStaffRevision] = useState(0);

  // Home UI state
  const [orgDetailsOpen, setOrgDetailsOpen] = useState(false);
  const guideStorageKey = `cm_org_guide_dismissed_${orgId}`;
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() =>
    typeof window !== "undefined" ? localStorage.getItem(guideStorageKey) === "1" : false,
  );

  // Branch search & post-create next actions
  const [branchSearch, setBranchSearch] = useState("");
  const [createdBranch, setCreatedBranch] = useState<Branch | null>(null);

  // Organisation edit dialog
  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [orgForm, setOrgForm] = useState<OrganisationFormValues>({
    name: "",
    tagline: "",
    type: 1,
    emailId: "",
    phoneNumber: "",
    logo: null,
    logoUrl: null,
  });
  const [uploadingOrgLogo, setUploadingOrgLogo] = useState(false);
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgDialogError, setOrgDialogError] = useState<string | null>(null);

  // Branch create/edit dialog
  const [branchForm, setBranchForm] = useState<BranchFormValues>(() => emptyBranchForm());
  const [branchDialogOpen, setBranchDialogOpen] = useState(() => section === "Branches" && actionParam === "add");
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchDialogError, setBranchDialogError] = useState<string | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);

  // Staff dialogs (Add / Appoint Manager, Manage Responsibilities, Edit Designation, Confirm Deactivate)
  const [staffDialogOpen, setStaffDialogOpen] = useState(() => section === "Members" && actionParam === "appoint-manager");
  const [staffDialogIntent, setStaffDialogIntent] = useState<StaffDialogIntent>(() =>
    section === "Members" && actionParam === "appoint-manager" ? "manager" : "staff",
  );
  const [staffDialogBranchId, setStaffDialogBranchId] = useState("");
  const [savingStaffDialog, setSavingStaffDialog] = useState(false);
  const [staffDialogError, setStaffDialogError] = useState<string | null>(null);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  const [rolePerson, setRolePerson] = useState<Staff | null>(null);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [editDesignation, setEditDesignation] = useState("");
  const [editBranchId, setEditBranchId] = useState("");
  const [savingStaffId, setSavingStaffId] = useState<string | null>(null);
  const [pendingDeactivate, setPendingDeactivate] = useState<Staff | null>(null);

  // Errors & notices
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const dismissGuide = (): void => {
    setGuideDismissed(true);
    if (typeof window !== "undefined") localStorage.setItem(guideStorageKey, "1");
  };

  const reopenGuide = (): void => {
    setGuideDismissed(false);
    if (typeof window !== "undefined") localStorage.removeItem(guideStorageKey);
  };

  useEffect(() => {
    let active = true;
    void api<OrganisationOverview>("organisations/current?includeCounts=true")
      .then((data) => {
        if (active) setOrganisation(data);
      })
      .catch((reason: unknown) => {
        if (active) setOverviewError(extractErrorMessage(reason, "Could not load the organisation."));
      });
    return () => {
      active = false;
    };
  }, [orgId]);

  const needsBranches = section === "Branches" || section === "Members";
  const needsRoles = section === "Members";

  useEffect(() => {
    if (!needsBranches || branches) return;
    let active = true;
    void readApi<Branch[]>("organisations/branches", 30_000)
      .then((data) => {
        if (active) {
          setBranches(data);
          setBranchError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) setBranchError(extractErrorMessage(reason, "Could not load branches."));
      });
    return () => {
      active = false;
    };
  }, [orgId, needsBranches, branches]);

  useEffect(() => {
    if (!needsRoles || branchRoles) return;
    let active = true;
    const load = async (): Promise<void> => {
      setRolesLoading(true);
      try {
        const roles = await readApi<Role[]>("rbac/branch-roles", 30_000);
        if (active) {
          setBranchRoles(roles.filter((role) => role.name !== "student" && role.name !== "guardian"));
          setRoleError(null);
        }
      } catch (reason: unknown) {
        if (active) setRoleError(extractErrorMessage(reason, "Could not load branch roles."));
      } finally {
        if (active) setRolesLoading(false);
      }
    };
    void Promise.resolve().then(load);
    return () => {
      active = false;
    };
  }, [needsRoles, branchRoles]);

  useEffect(() => {
    if (section !== "Members") return;
    let active = true;
    const loadPage = async (): Promise<void> => {
      setStaffLoading(true);
      setStaffError(null);
      try {
        const params = new URLSearchParams({
          page: String(staffPage + 1),
          pageSize: String(staffPageSize),
        });
        if (staffBranchFilter) params.set("branchId", staffBranchFilter);
        if (staffRoleFilter) params.set("roleId", staffRoleFilter);
        const res = await api<{ items: Staff[]; total: number }>(`organisations/staff/page?${params}`);
        if (!active) return;
        setStaff(res.items);
        setStaffTotal(res.total);
        const lastPage = Math.max(0, Math.ceil(res.total / staffPageSize) - 1);
        if (staffPage > lastPage) setStaffPage(lastPage);
      } catch (reason: unknown) {
        if (active) {
          setStaff([]);
          setStaffError(extractErrorMessage(reason, "Could not load staff."));
        }
      } finally {
        if (active) setStaffLoading(false);
      }
    };
    void loadPage();
    return () => {
      active = false;
    };
  }, [orgId, section, staffPage, staffPageSize, staffBranchFilter, staffRoleFilter, staffRevision]);

  const filteredBranches = useMemo(() => {
    if (!branches) return [];
    const query = branchSearch.trim().toLowerCase();
    if (!query) return branches;
    return branches.filter(
      (b) =>
        b.branchName.toLowerCase().includes(query) ||
        b.branchCode.toLowerCase().includes(query),
    );
  }, [branches, branchSearch]);

  const ensureSupportingDataForStaffDialog = async (): Promise<Branch[]> => {
    const fetchBranches = branches
      ? Promise.resolve(branches)
      : readApi<Branch[]>("organisations/branches", 30_000)
          .then((data) => {
            setBranches(data);
            setBranchError(null);
            return data;
          })
          .catch((reason: unknown) => {
            setStaffDialogError(extractErrorMessage(reason, "Could not load branches."));
            return [] as Branch[];
          });

    const fetchRoles = branchRoles
      ? Promise.resolve()
      : (() => {
          setRolesLoading(true);
          return readApi<Role[]>("rbac/branch-roles", 30_000)
            .then((roles) => {
              setBranchRoles(roles.filter((role) => role.name !== "student" && role.name !== "guardian"));
              setRoleError(null);
            })
            .catch((reason: unknown) => {
              setRoleError(extractErrorMessage(reason, "Could not load branch roles."));
            })
            .finally(() => {
              setRolesLoading(false);
            });
        })();

    const [loadedBranches] = await Promise.all([fetchBranches, fetchRoles]);
    return loadedBranches;
  };

  const openStaffWorkflow = async (intent: StaffDialogIntent, preselectedBranchId = ""): Promise<void> => {
    setStaffDialogError(null);
    setStaffDialogIntent(intent);
    setStaffDialogBranchId(preselectedBranchId);
    setStaffDialogOpen(true);
    const loadedBranches = await ensureSupportingDataForStaffDialog();
    if (!preselectedBranchId && loadedBranches.length === 1) {
      setStaffDialogBranchId(loadedBranches[0].id);
    }
  };

  const openEditOrganisation = (): void => {
    if (!organisation) return;
    setOrgDialogError(null);
    setOrgForm({
      name: organisation.name,
      tagline: organisation.tagline ?? "",
      type: organisation.type,
      emailId: organisation.emailId,
      phoneNumber: organisation.phoneNumber ?? "",
      logo: organisation.logo ?? null,
      logoUrl: organisation.logoUrl ?? null,
    });
    setOrgDialogOpen(true);
  };

  const saveOrganisation = async (): Promise<void> => {
    if (!organisation) return;
    setSavingOrg(true);
    setOrgDialogError(null);
    const { logoUrl, ...payload } = orgForm;
    try {
      const updated = await api<Organisation>(`organisations/update/${organisation.id}`, {
        method: "PUT",
        body: JSON.stringify({
          ...payload,
          tagline: payload.tagline.trim() || null,
          phoneNumber: payload.phoneNumber.trim() || null,
          ...(payload.logo !== undefined ? { logo: payload.logo } : {}),
        }),
      });
      setOrganisation((current) =>
        current ? { ...current, ...updated, logoUrl: updated.logoUrl ?? logoUrl ?? null } : current,
      );
      setOrgDialogOpen(false);
      setNotice("Organisation details updated.");
    } catch (reason: unknown) {
      setOrgDialogError(extractErrorMessage(reason, "Could not update organisation."));
    } finally {
      setSavingOrg(false);
    }
  };

  const openCreateBranch = (): void => {
    setBranchDialogError(null);
    setEditingBranch(null);
    setBranchForm(emptyBranchForm(organisation?.type ?? 1));
    setBranchDialogOpen(true);
  };

  const openEditBranch = (branch: Branch): void => {
    setBranchDialogError(null);
    setEditingBranch(branch);
    setBranchForm({
      branchName: branch.branchName,
      branchCode: branch.branchCode,
      type: branch.type,
      emailId: branch.emailId,
      phoneNumber: branch.phoneNumber ?? "",
      logo: branch.logo ?? null,
      logoUrl: branch.logoUrl ?? null,
    });
    setBranchDialogOpen(true);
  };

  const saveBranch = async (): Promise<void> => {
    setSavingBranch(true);
    setBranchDialogError(null);
    const { logoUrl, ...payload } = branchForm;
    try {
      if (editingBranch) {
        const updated = await api<Branch>(`organisations/branches/update/${editingBranch.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ...payload,
            phoneNumber: payload.phoneNumber.trim() || null,
            ...(payload.logo !== undefined ? { logo: payload.logo } : {}),
          }),
        });
        const nextBranch = { ...updated, logoUrl: updated.logoUrl ?? logoUrl ?? null };
        setBranches((current) => current?.map((item) => (item.id === updated.id ? nextBranch : item)) ?? null);
        setBranchDialogOpen(false);
        setEditingBranch(null);
        setNotice("Branch details updated.");
      } else {
        const created = await api<Branch>("organisations/branches/create", {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            phoneNumber: payload.phoneNumber.trim() || null,
            ...(payload.logo !== undefined ? { logo: payload.logo } : {}),
          }),
        });
        const nextBranch = { ...created, logoUrl: created.logoUrl ?? logoUrl ?? null };
        setBranches((current) => (current ? [...current, nextBranch] : [nextBranch]));
        setOrganisation((current) => (current ? { ...current, branchCount: current.branchCount + 1 } : current));
        setBranchDialogOpen(false);
        setBranchForm(emptyBranchForm(organisation?.type ?? 1));
        setCreatedBranch(nextBranch);
      }
    } catch (reason: unknown) {
      setBranchDialogError(
        extractErrorMessage(reason, editingBranch ? "Could not update branch." : "Could not create branch."),
      );
    } finally {
      setSavingBranch(false);
    }
  };

  const handleSaveStaffDialog = async (form: AddStaffForm | ExistingStaffAssignment): Promise<boolean> => {
    if (!staffDialogBranchId) {
      setStaffDialogError("Please select a branch first.");
      return false;
    }
    setSavingStaffDialog(true);
    setStaffDialogError(null);
    try {
      if ("userId" in form) {
        await api("rbac/assignments", {
          method: "PUT",
          body: JSON.stringify({ ...form, branchId: staffDialogBranchId }),
        });
      } else {
        await api<Staff>("organisations/staff/add", {
          method: "POST",
          body: JSON.stringify({
            ...form,
            branchId: staffDialogBranchId,
            phoneNumber: form.phoneNumber || null,
          }),
        });
        setOrganisation((current) => (current ? { ...current, staffCount: current.staffCount + 1 } : current));
      }
      setStaffRevision((value) => value + 1);
      setStaffDialogOpen(false);
      setNotice(
        staffDialogIntent === "manager"
          ? "Branch manager appointed."
          : staffDialogIntent === "teacher"
            ? "Teacher added."
            : "Staff member added.",
      );
      return true;
    } catch (reason: unknown) {
      setStaffDialogError(extractErrorMessage(reason, "Could not save staff assignment."));
      return false;
    } finally {
      setSavingStaffDialog(false);
    }
  };

  const updateStaff = async (staffMember: Staff, changes: StaffChanges): Promise<void> => {
    setSavingStaffId(staffMember.id);
    setError(null);
    try {
      const updated = await updateStaffMember(staffMember.id, changes);
      setStaff((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setNotice("Staff member updated.");
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "Could not update staff member."));
    } finally {
      setSavingStaffId(null);
    }
  };

  const openEditStaff = (person: Staff): void => {
    setEditingStaff(person);
    setEditDesignation(person.designation ?? "");
    setEditBranchId(person.branchId ?? "");
    setError(null);
  };

  const saveEditStaff = async (): Promise<void> => {
    if (!editingStaff) return;
    const trimmed = editDesignation.trim();
    if (!trimmed) return;
    const changes: StaffChanges = {};
    if (trimmed !== editingStaff.designation) changes.designation = trimmed;
    const nextBranch = editBranchId || null;
    if (nextBranch !== editingStaff.branchId) changes.branchId = nextBranch;
    if (Object.keys(changes).length === 0) {
      setEditingStaff(null);
      return;
    }
    await updateStaff(editingStaff, changes);
    setEditingStaff(null);
  };

  const branchManagerRole = branchRoles?.find((r) => r.name === "branch_manager");
  const teacherRole = branchRoles?.find((r) => r.name === "teacher");
  const defaultRoleId =
    staffDialogIntent === "manager"
      ? (branchManagerRole?.id ?? "")
      : staffDialogIntent === "teacher"
        ? (teacherRole?.id ?? "")
        : "";
  const selectedDialogBranchName =
    branches?.find((b) => b.id === staffDialogBranchId)?.branchName ?? "Selected branch";

  const loading =
    (section === "Dashboard" && !organisation && !overviewError) ||
    (section === "Branches" && !branches && !branchError);
  const loadError =
    section === "Dashboard"
      ? overviewError
      : section === "Branches"
        ? branchError
        : (branchError ?? staffError);

  const pageTitle =
    section === "Dashboard"
      ? "Home"
      : section === "Members"
        ? "Teachers & Staff"
        : "Branches";

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", display: "flex" }}>
      <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1360, mx: "auto", p: { xs: 2, md: 5 } }}>
        <PageHeader
          title={pageTitle}
          subtitle={organisation?.name ?? "Your institute"}
          action={
            section === "Dashboard" && guideDismissed && organisation ? (
              <Button size="small" variant="text" onClick={reopenGuide} sx={{ textTransform: "none" }}>
                Show setup guide
              </Button>
            ) : section === "Branches" ? (
              <Button variant="contained" disabled={!branches} startIcon={<AddOutlined />} onClick={openCreateBranch}>
                Add Branch
              </Button>
            ) : undefined
          }
        />

        {(error || loadError) && <Alert severity="error" sx={{ mb: 2 }}>{error ?? loadError}</Alert>}

        {loading ? (
          <PanelLoading padding={10} />
        ) : (
          <>
            {section === "Dashboard" && organisation && (
              <Stack spacing={2.5}>
                <Paper
                  variant="outlined"
                  sx={{ p: { xs: 2.5, md: 3 }, borderRadius: "12px", borderLeft: "4px solid", borderLeftColor: "primary.main" }}
                >
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={2}
                    justifyContent="space-between"
                    alignItems={{ xs: "flex-start", sm: "center" }}
                  >
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 0 }}>
                      <Avatar
                        src={organisation.logoUrl ?? undefined}
                        alt={organisation.name}
                        sx={{ width: 52, height: 52, bgcolor: "primary.main", flexShrink: 0 }}
                      >
                        <ApartmentOutlined />
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="h5" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>
                          {organisation.name}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                          {orgTypeLabel(organisation.type)}
                          {organisation.tagline ? ` · ${organisation.tagline}` : ""}
                        </Typography>
                      </Box>
                    </Stack>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
                      <Button
                        size="small"
                        endIcon={
                          <ExpandMoreOutlined
                            sx={{ transform: orgDetailsOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}
                          />
                        }
                        onClick={() => setOrgDetailsOpen((prev) => !prev)}
                        sx={{ textTransform: "none" }}
                      >
                        {orgDetailsOpen ? "Hide details" : "Details"}
                      </Button>
                      <Button variant="outlined" size="small" startIcon={<EditOutlined />} onClick={openEditOrganisation}>
                        Edit
                      </Button>
                    </Stack>
                  </Stack>

                  <Collapse in={orgDetailsOpen}>
                    <Divider sx={{ my: 2 }} />
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr 1fr" }, gap: 2 }}>
                      <Box>
                        <Typography variant="caption" color="text.secondary" display="block">EMAIL</Typography>
                        <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{organisation.emailId}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary" display="block">PHONE</Typography>
                        <Typography variant="body2">{organisation.phoneNumber || "Not provided"}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary" display="block">STATUS</Typography>
                        <StatusChip status={organisation.status} />
                      </Box>
                    </Box>
                  </Collapse>
                </Paper>

                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
                  <StatCard
                    icon={<ApartmentOutlined />}
                    label="Branches"
                    value={organisation.branchCount}
                    onClick={() => router.push(`/branches${contextQuery}`)}
                  />
                  <StatCard
                    icon={<GroupsOutlined />}
                    label="Teachers & Staff"
                    value={organisation.staffCount}
                    onClick={() => router.push(`/members${contextQuery}`)}
                  />
                </Box>

                <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
                  <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
                    Quick actions
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    Common tasks for managing {organisation.name}
                  </Typography>
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" },
                      gap: 1.5,
                    }}
                  >
                    {[
                      { label: "Add Branch", icon: <AddOutlined />, onClick: openCreateBranch },
                      { label: "Appoint Branch Manager", icon: <SupervisorAccountOutlined />, onClick: () => void openStaffWorkflow("manager") },
                      { label: "Add Staff", icon: <PersonAddOutlined />, onClick: () => void openStaffWorkflow("staff") },
                      { label: "Add Academic Year", icon: <CalendarMonthOutlined />, href: `/academic-sessions${withQueryParam(contextQuery, "action", "add")}` },
                      { label: "Add Subject", icon: <MenuBookOutlined />, href: `/subjects${withQueryParam(contextQuery, "action", "add")}` },
                      { label: "Manage Website", icon: <PublicOutlined />, href: `/org-page${contextQuery}` },
                    ].map((action) => (
                      <Button
                        key={action.label}
                        variant="outlined"
                        startIcon={action.icon}
                        {...(action.href ? { component: Link, href: action.href } : { onClick: action.onClick })}
                        sx={{ justifyContent: "flex-start", py: 1.5, px: 2, textTransform: "none", fontWeight: 600 }}
                      >
                        {action.label}
                      </Button>
                    ))}
                  </Box>
                </Paper>

                {!guideDismissed && (
                  <GettingStartedGuide
                    organisation={organisation}
                    contextQuery={contextQuery}
                    onDismiss={dismissGuide}
                    onEditOrganisation={openEditOrganisation}
                    onAddBranch={openCreateBranch}
                    onAppointManager={() => void openStaffWorkflow("manager")}
                  />
                )}
              </Stack>
            )}

            {section === "Branches" && (
              <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  justifyContent="space-between"
                  alignItems={{ xs: "stretch", sm: "center" }}
                  spacing={2}
                  sx={{ mb: 2 }}
                >
                  <Box>
                    <Typography variant="h6" fontWeight={700}>
                      All branches
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Select a branch to view details, edit info, or manage its staff.
                    </Typography>
                  </Box>
                  {branches && branches.length > 0 && (
                    <TextField
                      size="small"
                      placeholder="Search branches…"
                      value={branchSearch}
                      onChange={(event) => setBranchSearch(event.target.value)}
                      slotProps={{
                        input: {
                          startAdornment: (
                            <InputAdornment position="start">
                              <SearchOutlined fontSize="small" />
                            </InputAdornment>
                          ),
                        },
                      }}
                      sx={{ minWidth: { sm: 240 } }}
                    />
                  )}
                </Stack>

                {filteredBranches.length > 0 ? (
                  <List disablePadding sx={{ display: "grid", gap: 1.5 }}>
                    {filteredBranches.map((branch) => (
                      <ListItem key={branch.id} disablePadding>
                        <Paper variant="outlined" sx={{ width: "100%", p: { xs: 2, sm: 2.5 }, borderRadius: "12px" }}>
                          <Stack
                            direction={{ xs: "column", sm: "row" }}
                            justifyContent="space-between"
                            alignItems={{ xs: "flex-start", sm: "center" }}
                            spacing={2}
                          >
                            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                              <Avatar
                                src={branch.logoUrl ?? undefined}
                                alt={branch.branchName}
                                sx={{ bgcolor: "primary.main", flexShrink: 0 }}
                              >
                                <ApartmentOutlined />
                              </Avatar>
                              <Box sx={{ minWidth: 0 }}>
                                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                  <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>
                                    {branch.branchName}
                                  </Typography>
                                  <StatusChip status={branch.status} />
                                </Stack>
                                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
                                  Code: {branch.branchCode}
                                  {branch.emailId ? ` · ${branch.emailId}` : ""}
                                  {branch.phoneNumber ? ` · ${branch.phoneNumber}` : ""}
                                </Typography>
                              </Box>
                            </Stack>

                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ flexShrink: 0 }}>
                              <Button
                                size="small"
                                variant="contained"
                                component={Link}
                                href={`/branches/${branch.id}${contextQuery}`}
                              >
                                View Branch
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                component={Link}
                                href={`/branches/${branch.id}${withQueryParam(contextQuery, "view", "staff")}`}
                              >
                                Manage Staff
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={() => openEditBranch(branch)}
                              >
                                Edit Details
                              </Button>
                              <Button
                                size="small"
                                variant="text"
                                onClick={() => void openStaffWorkflow("manager", branch.id)}
                              >
                                Appoint Manager
                              </Button>
                            </Stack>
                          </Stack>
                        </Paper>
                      </ListItem>
                    ))}
                  </List>
                ) : (
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
                    {branchSearch.trim()
                      ? "No branches match your search."
                      : "No branches have been added yet."}
                  </Typography>
                )}
              </Paper>
            )}

            {section === "Members" && (
              <Stack spacing={2}>
                <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
                  <Stack
                    direction={{ xs: "column", md: "row" }}
                    justifyContent="space-between"
                    alignItems={{ xs: "stretch", md: "center" }}
                    spacing={2}
                    sx={{ mb: 2.5 }}
                  >
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ flex: 1 }}>
                      <TextField
                        select
                        size="small"
                        label="Branch"
                        value={staffBranchFilter}
                        onChange={(event) => {
                          setStaffBranchFilter(event.target.value);
                          setStaffPage(0);
                        }}
                        slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                        sx={{ minWidth: { sm: 200 } }}
                      >
                        <MenuItem value="">All branches</MenuItem>
                        {(branches ?? []).map((branch) => (
                          <MenuItem key={branch.id} value={branch.id}>
                            {branch.branchName}
                          </MenuItem>
                        ))}
                      </TextField>
                      <TextField
                        select
                        size="small"
                        label="Role"
                        value={staffRoleFilter}
                        disabled={rolesLoading || Boolean(roleError)}
                        onChange={(event) => {
                          setStaffRoleFilter(event.target.value);
                          setStaffPage(0);
                        }}
                        slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                        sx={{ minWidth: { sm: 200 } }}
                      >
                        <MenuItem value="">All roles</MenuItem>
                        {(branchRoles ?? []).map((role) => (
                          <MenuItem key={role.id} value={role.id}>
                            {permissionLabel(role.name)}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Stack>

                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <Button
                        variant="contained"
                        size="small"
                        startIcon={<PersonAddOutlined />}
                        onClick={() => void openStaffWorkflow("teacher", staffBranchFilter)}
                      >
                        Add Teacher
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<AddOutlined />}
                        onClick={() => void openStaffWorkflow("staff", staffBranchFilter)}
                      >
                        Add Staff
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<SupervisorAccountOutlined />}
                        onClick={() => void openStaffWorkflow("manager", staffBranchFilter)}
                      >
                        Appoint Branch Manager
                      </Button>
                    </Stack>
                  </Stack>

                  {roleError && <Alert severity="warning" sx={{ mb: 2 }}>{roleError}</Alert>}

                  {staffLoading ? (
                    <PanelLoading padding={6} />
                  ) : staff.length > 0 ? (
                    <List disablePadding>
                      {staff.map((person) => (
                        <StaffListRow
                          key={person.id}
                          person={person}
                          branches={branches ?? []}
                          disabled={savingStaffId === person.id}
                          onDesignationChange={(member, designation) => {
                            if (designation !== member.designation) void updateStaff(member, { designation });
                          }}
                          onBranchChange={(member, branchId) => void updateStaff(member, { branchId })}
                          onStatusChange={(member, status) => {
                            if (status === 0) {
                              setPendingDeactivate(member);
                            } else {
                              void updateStaff(member, { status });
                            }
                          }}
                          onManageRoles={setRolePerson}
                          onEditDetails={openEditStaff}
                        />
                      ))}
                    </List>
                  ) : (
                    <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
                      {staffBranchFilter || staffRoleFilter
                        ? "No teachers or staff match the selected filters."
                        : "No teachers or staff have been added yet."}
                    </Typography>
                  )}

                  <TablePagination
                    component="div"
                    count={staffTotal}
                    page={staffPage}
                    rowsPerPage={staffPageSize}
                    rowsPerPageOptions={[5, 10, 25, 50]}
                    onPageChange={(_, next) => setStaffPage(next)}
                    onRowsPerPageChange={(event) => {
                      setStaffPageSize(Number(event.target.value));
                      setStaffPage(0);
                    }}
                  />
                </Paper>
              </Stack>
            )}
          </>
        )}
      </Box>

      {/* Edit Organisation Dialog */}
      <Dialog
        open={orgDialogOpen}
        onClose={() => !savingOrg && !uploadingOrgLogo && setOrgDialogOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle component="div" sx={{ pb: 1 }}>
          <Typography variant="h6" component="h2" fontWeight={700}>
            Edit organisation
          </Typography>
          <DialogContentText sx={{ mt: 0.5 }}>Update your institute details and logo.</DialogContentText>
        </DialogTitle>
        <DialogContent dividers sx={{ pt: 3, pb: 3 }}>
          <Stack spacing={2.5}>
            {orgDialogError && <Alert severity="error">{orgDialogError}</Alert>}
            <ImageUpload
              label="Organisation logo"
              entityType="organisation"
              entityId={organisation?.id}
              value={orgForm.logo}
              imageUrl={orgForm.logoUrl}
              fallbackIcon={<ApartmentOutlined />}
              disabled={savingOrg}
              onUploadingChange={setUploadingOrgLogo}
              onChange={(logo, logoUrl) =>
                setOrgForm((current) => ({ ...current, logo, logoUrl: logoUrl ?? null }))
              }
            />
            <TextField
              required
              label="Organisation name"
              value={orgForm.name}
              onChange={(event) => setOrgForm((current) => ({ ...current, name: event.target.value }))}
            />
            <TextField
              label="Tagline"
              value={orgForm.tagline}
              onChange={(event) => setOrgForm((current) => ({ ...current, tagline: event.target.value }))}
            />
            <TextField
              select
              label="Organisation type"
              value={orgForm.type}
              onChange={(event) => setOrgForm((current) => ({ ...current, type: Number(event.target.value) }))}
            >
              <MenuItem value={1}>School</MenuItem>
              <MenuItem value={2}>Coaching</MenuItem>
            </TextField>
            <TextField
              required
              type="email"
              label="Email"
              value={orgForm.emailId}
              onChange={(event) => setOrgForm((current) => ({ ...current, emailId: event.target.value }))}
            />
            <TextField
              label="Phone number"
              value={orgForm.phoneNumber}
              onChange={(event) => setOrgForm((current) => ({ ...current, phoneNumber: event.target.value }))}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
          <Button onClick={() => setOrgDialogOpen(false)} disabled={savingOrg || uploadingOrgLogo}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void saveOrganisation()}
            disabled={savingOrg || uploadingOrgLogo || !orgForm.name.trim() || !orgForm.emailId.trim()}
          >
            {savingOrg ? "Saving…" : "Save changes"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Branch Create / Edit Dialog */}
      <BranchFormDialog
        open={branchDialogOpen}
        mode={editingBranch ? "edit" : "create"}
        branchId={editingBranch?.id}
        form={branchForm}
        onChange={setBranchForm}
        saving={savingBranch}
        error={branchDialogError}
        onClose={() => {
          setBranchDialogOpen(false);
          setEditingBranch(null);
        }}
        onSave={() => void saveBranch()}
      />

      {/* Post-Branch Creation Next Actions Dialog */}
      <Dialog
        open={Boolean(createdBranch)}
        onClose={() => setCreatedBranch(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="branch-created-title"
      >
        <DialogTitle id="branch-created-title">
          {createdBranch ? `${createdBranch.branchName} created` : "Branch created"}
        </DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            What would you like to do next for this branch?
          </DialogContentText>
          <Stack spacing={1.25}>
            <Button
              variant="contained"
              startIcon={<SupervisorAccountOutlined />}
              onClick={() => {
                const target = createdBranch;
                setCreatedBranch(null);
                if (target) void openStaffWorkflow("manager", target.id);
              }}
            >
              Appoint Branch Manager
            </Button>
            <Button
              variant="outlined"
              startIcon={<PersonAddOutlined />}
              onClick={() => {
                const target = createdBranch;
                setCreatedBranch(null);
                if (target) void openStaffWorkflow("staff", target.id);
              }}
            >
              Add Teachers &amp; Staff
            </Button>
            {createdBranch && (
              <Button
                variant="outlined"
                component={Link}
                href={`/branches/${createdBranch.id}${contextQuery}`}
                onClick={() => setCreatedBranch(null)}
              >
                View Branch
              </Button>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreatedBranch(null)}>Do This Later</Button>
        </DialogActions>
      </Dialog>

      {/* Add Staff / Teacher / Appoint Branch Manager Dialog */}
      {staffDialogOpen && (
        <AddStaffDialog
          key={`${staffDialogIntent}-${staffDialogBranchId}`}
          open={staffDialogOpen}
          existingStaffOrgId={orgId}
          branchId={staffDialogBranchId}
          branches={branches ?? []}
          onBranchChange={setStaffDialogBranchId}
          branchName={selectedDialogBranchName}
          branchRoles={branchRoles ?? []}
          defaultRoleId={defaultRoleId}
          rolesLoading={rolesLoading}
          saving={savingStaffDialog}
          error={staffDialogError || roleError}
          title={
            staffDialogIntent === "manager"
              ? "Appoint Branch Manager"
              : staffDialogIntent === "teacher"
                ? "Add Teacher"
                : "Add Staff"
          }
          subtitle={
            staffDialogIntent === "manager"
              ? "Select a branch, choose an existing or new staff member, and assign the Branch Manager role."
              : "Select a branch and add a team member."
          }
          submitLabel={
            staffDialogIntent === "manager"
              ? "Appoint Manager"
              : staffDialogIntent === "teacher"
                ? "Add Teacher"
                : "Add Staff"
          }
          onClose={() => setStaffDialogOpen(false)}
          onSave={handleSaveStaffDialog}
        />
      )}

      {/* Deliberate Edit Designation / Primary Branch Dialog */}
      <Dialog
        open={Boolean(editingStaff)}
        onClose={() => !savingStaffId && setEditingStaff(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="edit-staff-title"
      >
        <DialogTitle id="edit-staff-title">
          Edit Designation{editingStaff ? ` · ${editingStaff.firstName} ${editingStaff.lastName}` : ""}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              required
              fullWidth
              label="Designation"
              value={editDesignation}
              onChange={(event) => setEditDesignation(event.target.value)}
            />
            <TextField
              select
              fullWidth
              label="Primary branch"
              value={editBranchId}
              onChange={(event) => setEditBranchId(event.target.value)}
            >
              <MenuItem value="">No primary branch</MenuItem>
              {(branches ?? []).map((branch) => (
                <MenuItem key={branch.id} value={branch.id}>
                  {branch.branchName}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingStaff(null)} disabled={Boolean(savingStaffId)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={Boolean(savingStaffId) || !editDesignation.trim()}
            onClick={() => void saveEditStaff()}
          >
            {savingStaffId ? "Saving…" : "Save"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Confirm Deactivate Staff Dialog */}
      <Dialog
        open={Boolean(pendingDeactivate)}
        onClose={() => !savingStaffId && setPendingDeactivate(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="deactivate-staff-title"
      >
        <DialogTitle id="deactivate-staff-title">Deactivate staff member?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {pendingDeactivate
              ? `${pendingDeactivate.firstName} ${pendingDeactivate.lastName} will be marked inactive and will lose access until reactivated.`
              : ""}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingDeactivate(null)} disabled={Boolean(savingStaffId)}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={Boolean(savingStaffId)}
            onClick={() => {
              if (!pendingDeactivate) return;
              const target = pendingDeactivate;
              setPendingDeactivate(null);
              void updateStaff(target, { status: 0 });
            }}
          >
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>

      {/* Manage Responsibilities Dialog */}
      <ManageRolesDialog
        key={rolePerson?.userId ?? "none"}
        open={Boolean(rolePerson)}
        orgId={orgId}
        person={rolePerson}
        branches={branches ?? []}
        onClose={() => setRolePerson(null)}
      />

      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
    </Box>
  );
}
