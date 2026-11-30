"use client";

import { PanelLoading } from "@/components/common/panel-loading";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Alert, Avatar, Box, Button, Divider, List, ListItem, ListItemButton, Paper, Snackbar,
  MenuItem, Stack, Tab, Tabs, TextField, Typography, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions,
} from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import AddOutlined from "@mui/icons-material/AddOutlined";
import { ImageUpload } from "@/components/common/image-upload";
import { BranchFormDialog, type BranchFormValues } from "@/components/branch/branch-form-dialog";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { orgTypeLabel } from "@/lib/formatters";
import type { Organisation, Branch, Staff } from "@/types/domain";
import { updateStaffMember, type StaffChanges } from "@/features/staff/staff-api";
const ManageRolesDialog = dynamic(() => import("@/features/staff/manage-roles-dialog").then((mod) => mod.ManageRolesDialog));
import { StaffListRow } from "@/components/common/staff-list-row";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { StatusChip } from "@/components/common/status-chip";
import { useActiveContextQuery } from "@/lib/active-context";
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

const emptyBranchForm = (type = 1): BranchFormValues => ({
  branchName: "",
  branchCode: "",
  type,
  emailId: "",
  phoneNumber: "",
  logo: null,
  logoUrl: null,
});

export function OrganisationAdminDashboard({ orgId, section }: { orgId: string; section: "Dashboard" | "Branches" | "Members" }) {
  const contextQuery = useActiveContextQuery();
  const [memberTab, setMemberTab] = useState(0);
  const [organisation, setOrganisation] = useState<OrganisationOverview | null>(null);
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [orgForm, setOrgForm] = useState<OrganisationFormValues>({
    name: "", tagline: "", type: 1, emailId: "", phoneNumber: "", logo: null, logoUrl: null,
  });
  const [uploadingOrgLogo, setUploadingOrgLogo] = useState(false);
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgDialogError, setOrgDialogError] = useState<string | null>(null);
  const [branchForm, setBranchForm] = useState<BranchFormValues>(() => emptyBranchForm());
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchDialogError, setBranchDialogError] = useState<string | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [savingStaffId, setSavingStaffId] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [staffError, setStaffError] = useState<string | null>(null);
  const needsBranches = section === "Branches" || (section === "Members" && memberTab === 0);
  const needsStaff = section === "Members" && memberTab === 0;
  const loading = (section === "Dashboard" && !organisation && !overviewError) ||
    (needsBranches && !branches && !branchError) || (needsStaff && !staff && !staffError);
  const loadError = section === "Dashboard" ? overviewError : needsBranches ? branchError ?? (needsStaff ? staffError : null) : null;
  const [error, setError] = useState<string | null>(null);
  const [staffNotice, setStaffNotice] = useState("");
  const [rolePerson, setRolePerson] = useState<Staff | null>(null);

  useEffect(() => {
    let active = true;
    void api<OrganisationOverview>("organisations/current?includeCounts=true")
      .then((data) => { if (active) setOrganisation(data); })
      .catch((reason: unknown) => { if (active) setOverviewError(extractErrorMessage(reason, "Could not load the organisation.")); });
    return () => { active = false; };
  }, [orgId]);

  useEffect(() => {
    if (!needsBranches || branches) return;
    let active = true;
    void readApi<Branch[]>("organisations/branches", 30_000)
      .then((data) => { if (active) { setBranches(data); setBranchError(null); } })
      .catch((reason: unknown) => { if (active) setBranchError(extractErrorMessage(reason, "Could not load branches.")); });
    return () => { active = false; };
  }, [orgId, needsBranches, branches]);

  useEffect(() => {
    if (!needsStaff || staff) return;
    let active = true;
    void api<Staff[]>("organisations/staff")
      .then((data) => { if (active) { setStaff(data); setStaffError(null); } })
      .catch((reason: unknown) => { if (active) setStaffError(extractErrorMessage(reason, "Could not load staff.")); });
    return () => { active = false; };
  }, [orgId, needsStaff, staff]);

  const openEditOrganisation = () => {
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

  const saveOrganisation = async () => {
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
      setStaffNotice("Organisation details updated.");
    } catch (reason) {
      setOrgDialogError(extractErrorMessage(reason, "Could not update organisation."));
    } finally {
      setSavingOrg(false);
    }
  };

  const openCreateBranch = () => {
    setBranchDialogError(null);
    setEditingBranch(null);
    setBranchForm(emptyBranchForm(organisation?.type ?? 1));
    setBranchDialogOpen(true);
  };

  const openEditBranch = (branch: Branch) => {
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

  const saveBranch = async () => {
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
        setBranches((current) => current?.map((item) => item.id === updated.id ? nextBranch : item) ?? null);
        setBranchDialogOpen(false);
        setEditingBranch(null);
        setStaffNotice("Branch details updated.");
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
        setBranches((current) => [...(current ?? []), nextBranch]);
        setOrganisation((current) => current ? { ...current, branchCount: current.branchCount + 1 } : current);
        setBranchDialogOpen(false);
        setBranchForm(emptyBranchForm(organisation?.type ?? 1));
        setStaffNotice("Branch created.");
      }
    } catch (reason) {
      setBranchDialogError(extractErrorMessage(reason, editingBranch ? "Could not update branch." : "Could not create branch."));
    } finally { setSavingBranch(false); }
  };

  const updateStaff = async (staffMember: Staff, changes: StaffChanges) => {
    setSavingStaffId(staffMember.id);
    setError(null);
    try {
      const updated = await updateStaffMember(staffMember.id, changes);
      setStaff((current) => current?.map((item) => item.id === updated.id ? updated : item) ?? null);
      setStaffNotice("Staff member updated.");
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not update staff member."));
    } finally { setSavingStaffId(null); }
  };

  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default", display: "flex" }}>

      <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1360, mx: "auto", p: { xs: 2, md: 5 } }}>
        <PageHeader title={section} subtitle={organisation?.name ?? "Your organisation"} />
        {(error || loadError) && <Alert severity="error" sx={{ mb: 2 }}>{error ?? loadError}</Alert>}
        {loading ? <PanelLoading padding={10} /> : <>
          {section === "Dashboard" && <Stack spacing={2.5}>
            {organisation && <Paper variant="outlined" sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px", borderLeft: "4px solid", borderLeftColor: "primary.main" }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }}>
                <Stack direction="row" spacing={2} alignItems="center" sx={{ minWidth: 0 }}>
                  <Avatar src={organisation.logoUrl ?? undefined} alt={organisation.name} sx={{ width: 52, height: 52, bgcolor: "primary.main", flexShrink: 0 }}>
                    <ApartmentOutlined />
                  </Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="overline" color="primary.main" fontWeight={700}>ORGANISATION OVERVIEW</Typography>
                    <Typography variant="h5" fontWeight={700} sx={{ mt: 0.25 }}>{organisation.name}</Typography>
                    {organisation.tagline && <Typography color="text.secondary" sx={{ mt: 0.25 }}>{organisation.tagline}</Typography>}
                  </Box>
                </Stack>
                <Button variant="outlined" size="small" startIcon={<EditOutlined />} onClick={openEditOrganisation} sx={{ flexShrink: 0 }}>
                  Edit organisation
                </Button>
              </Stack>
              <Divider sx={{ my: 2.5 }} />
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 3 }}>
                <Box><Typography variant="caption" color="text.secondary" display="block">TYPE</Typography><Typography>{orgTypeLabel(organisation.type)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary" display="block">EMAIL</Typography><Typography sx={{ overflowWrap: "anywhere" }}>{organisation.emailId}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary" display="block">PHONE</Typography><Typography>{organisation.phoneNumber || "Not provided"}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary" display="block">STATUS</Typography><StatusChip status={organisation.status} /></Box>
              </Box>
            </Paper>}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <StatCard icon={<ApartmentOutlined />} label="Branches" value={organisation?.branchCount ?? 0} />
              <StatCard icon={<GroupsOutlined />} label="Staff members" value={organisation?.staffCount ?? 0} />
            </Stack>
          </Stack>}
          {section === "Branches" && <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
              <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "center" }} spacing={1} sx={{ mb: 1 }}>
                <Box><Typography variant="h6" fontWeight={700}>Branches</Typography><Typography variant="body2" color="text.secondary">Manage branches in your organisation</Typography></Box>
                <Button variant="contained" disabled={!branches} startIcon={<AddOutlined />} onClick={openCreateBranch}>Add branch</Button>
              </Stack>
              {branches?.length ? <List disablePadding sx={{ display: "grid", gap: 1.5, mt: 2 }}>{branches.map((branch) => <ListItem key={branch.id} disablePadding>
                <Paper variant="outlined" sx={{ width: "100%", overflow: "hidden" }}><ListItemButton component={Link} href={`/branches/${branch.id}${contextQuery}`} sx={{ display: "block", p: { xs: 2, sm: 2.5 }, "&:hover": { bgcolor: "action.hover" } }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2} sx={{ mb: 2 }}>
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                      <Avatar src={branch.logoUrl ?? undefined} alt={branch.branchName} sx={{ bgcolor: "primary.main", flexShrink: 0 }}>
                        <ApartmentOutlined />
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>{branch.branchName}</Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>Branch code: {branch.branchCode}</Typography>
                      </Box>
                    </Stack>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<EditOutlined />}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          openEditBranch(branch);
                        }}
                      >
                        Edit
                      </Button>
                      <StatusChip status={branch.status} />
                    </Stack>
                  </Stack>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1.5fr) minmax(0, 1fr)" }, gap: { xs: 1, sm: 2 } }}>
                    <Box sx={{ minWidth: 0 }}><Typography variant="caption" color="text.secondary" display="block">EMAIL</Typography><Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{branch.emailId}</Typography></Box>
                    <Box sx={{ minWidth: 0 }}><Typography variant="caption" color="text.secondary" display="block">PHONE</Typography><Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{branch.phoneNumber || "Not provided"}</Typography></Box>
                  </Box>
                </ListItemButton></Paper>
              </ListItem>)}</List> : <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>No branches have been added yet.</Typography>}
          </Paper>}
          {section === "Members" && <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
            <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>Members</Typography>
            <Box sx={{ borderBottom: "1px solid", borderColor: "divider", mb: 1 }}><Tabs value={memberTab} onChange={(_, value) => setMemberTab(value)} aria-label="Member categories"><Tab label="Staff" /><Tab label="Students" /></Tabs></Box>
            {memberTab === 0 ? staff?.length ? <List disablePadding>{staff.map((person) => <StaffListRow key={person.id} person={person} branches={branches ?? []} disabled={savingStaffId === person.id}
              onDesignationChange={(member, designation) => { if (designation !== member.designation) void updateStaff(member, { designation }); }}
              onBranchChange={(member, branchId) => void updateStaff(member, { branchId })}
              onStatusChange={(member, status) => void updateStaff(member, { status })} onManageRoles={setRolePerson} />)}</List> : <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>No staff members found.</Typography> : <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>Student records will appear here.</Typography>}
          </Paper>}
        </>}
      </Box>
      <Dialog open={orgDialogOpen} onClose={() => !savingOrg && !uploadingOrgLogo && setOrgDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle component="div" sx={{ pb: 1 }}>
          <Typography variant="h6" component="h2" fontWeight={700}>Edit organisation</Typography>
          <DialogContentText sx={{ mt: 0.5 }}>Update your organisation details and logo.</DialogContentText>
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
              onChange={(logo, logoUrl) => setOrgForm((current) => ({ ...current, logo, logoUrl: logoUrl ?? null }))}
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
          <Button onClick={() => setOrgDialogOpen(false)} disabled={savingOrg || uploadingOrgLogo}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => void saveOrganisation()}
            disabled={savingOrg || uploadingOrgLogo || !orgForm.name.trim() || !orgForm.emailId.trim()}
          >
            {savingOrg ? "Saving…" : "Save organisation"}
          </Button>
        </DialogActions>
      </Dialog>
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
      <Snackbar open={Boolean(staffNotice)} autoHideDuration={3500} onClose={() => setStaffNotice("")} message={staffNotice} />
      <ManageRolesDialog open={Boolean(rolePerson)} orgId={orgId} person={rolePerson} branches={branches ?? []} onClose={() => setRolePerson(null)} />
    </Box>
  );
}
