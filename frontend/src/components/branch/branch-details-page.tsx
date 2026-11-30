"use client";

import { PanelLoading } from "@/components/common/panel-loading";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Alert, Avatar, Box, Breadcrumbs, Button, Divider, Link as MuiLink, List, ListItem, ListItemText, MenuItem, Paper, Snackbar, Stack, TablePagination, TextField, Typography } from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { ImageUpload } from "@/components/common/image-upload";
import { BranchFormDialog, type BranchFormValues } from "@/components/branch/branch-form-dialog";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import type { Branch, Role, Staff } from "@/types/domain";
import type { AddStaffForm, ExistingStaffAssignment } from "@/features/staff/add-staff-dialog";
const AddStaffDialog = dynamic(() => import("@/features/staff/add-staff-dialog").then((mod) => mod.AddStaffDialog));
import { updateStaffMember, type StaffChanges } from "@/features/staff/staff-api";
import { StaffListRow } from "@/components/common/staff-list-row";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { StatusChip } from "@/components/common/status-chip";
import { useRouter } from "next/navigation";
import { useActiveContextQuery } from "@/lib/active-context";
import Link from "next/link";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { readBranchIdentity, readBranchSummary, type BranchSummary } from "./branch-data";

type BranchOption = Pick<Branch, "id" | "branchName">;
export function BranchDetailsPage({ orgId, branchId, branchManager = false, initialStaffView = false }: { orgId: string; branchId: string; branchManager?: boolean; initialStaffView?: boolean }) {
  const router = useRouter();
  const contextQuery = useActiveContextQuery();
  const [branchName, setBranchName] = useState<string | null>(null);
  const [summary, setSummary] = useState<BranchSummary | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchRoles, setBranchRoles] = useState<Role[]>([]);
  const [roleId, setRoleId] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [revision, setRevision] = useState(0);
  const [roleError, setRoleError] = useState("");
  const [staffLoading, setStaffLoading] = useState(true);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [staffView, setStaffView] = useState(initialStaffView);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [staffNotice, setStaffNotice] = useState("");
  const [editBranchOpen, setEditBranchOpen] = useState(false);
  const [savingBranch, setSavingBranch] = useState(false);
  const [branchDialogError, setBranchDialogError] = useState<string | null>(null);
  const [branchForm, setBranchForm] = useState<BranchFormValues>({
    branchName: "",
    branchCode: "",
    type: 1,
    emailId: "",
    phoneNumber: "",
    logo: null,
    logoUrl: null,
  });
  useEffect(() => {
    if (staffView || summary) return;
    let active = true;
    void readBranchSummary(orgId, branchId, branchManager)
      .then((data) => { if (active) { setSummary(data); setBranchName(data.branch.branchName); setSummaryError(null); } })
      .catch((reason: unknown) => { if (active) setSummaryError(extractErrorMessage(reason, "Could not load branch details.")); });
    return () => { active = false; };
  }, [orgId, branchId, branchManager, staffView, summary]);

  useEffect(() => {
    if (!staffView) return;
    let active = true;
    const load = async (): Promise<void> => {
      if (!active) return;
      setStaffLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ branchId, page: String(page + 1), pageSize: String(pageSize) });
        if (roleId) params.set("roleId", roleId);
        const [members, options] = await Promise.all([
          api<{ items: Staff[]; total: number }>(`organisations/staff/page?${params}`),
          branchManager
            ? readBranchIdentity(orgId, branchId).then((branch) => [{ id: branchId, branchName: branch.branchName }])
            : readApi<BranchOption[]>("organisations/branches", 30_000),
        ]);
        if (active) {
          setStaff(members.items);
          setTotal(members.total);
          const lastPage = Math.max(0, Math.ceil(members.total / pageSize) - 1);
          if (page > lastPage) setPage(lastPage);
          setBranches(options);
          setBranchName((name) => name ?? options.find((branch) => branch.id === branchId)?.branchName ?? null);
        }
      } catch (reason) {
        if (active) {
          setStaff([]);
          setError(extractErrorMessage(reason, "Could not load branch staff."));
        }
      } finally {
        if (active) setStaffLoading(false);
      }
    };
    void Promise.resolve().then(load);
    return () => { active = false; };
  }, [orgId, branchId, branchManager, staffView, roleId, page, pageSize, revision]);

  useEffect(() => {
    if (!staffView) return;
    let active = true;
    void readApi<Role[]>("rbac/branch-roles", 30_000)
      .then((roles) => {
        if (active) {
          setBranchRoles(roles.filter((role) => role.name !== "student" && role.name !== "guardian"));
          setRoleError("");
        }
      })
      .catch((reason: unknown) => { if (active) setRoleError(extractErrorMessage(reason, "Could not load branch roles.")); })
      .finally(() => { if (active) setRolesLoading(false); });
    return () => { active = false; };
  }, [staffView]);

  const updateStaff = async (person: Staff, changes: StaffChanges) => {
    setSaving(true); setError(null);
    try {
      const updated = await updateStaffMember(person.id, changes);
      setRevision((value) => value + 1);
      setStaffNotice("Staff member updated.");
      if (person.branchId === branchId && updated.branchId !== branchId) {
        setSummary((current) => current ? { ...current, staffCount: Math.max(0, current.staffCount - 1) } : current);
      }
    } catch (reason) { setError(extractErrorMessage(reason, "Could not update staff.")); }
    finally { setSaving(false); }
  };

  const addStaff = async (staffForm: AddStaffForm | ExistingStaffAssignment): Promise<boolean> => {
    setSaving(true); setDialogError(null);
    try {
      if ("userId" in staffForm) {
        await api("rbac/assignments", { method: "PUT", body: JSON.stringify({ ...staffForm, branchId }) });
      } else {
        await api<Staff>("organisations/staff/add", { method: "POST", body: JSON.stringify({ ...staffForm, branchId, phoneNumber: staffForm.phoneNumber || null }) });
      }
      setRevision((value) => value + 1);
      setSummary(null);
      setStaffNotice("Staff role assigned.");
      setAddDialogOpen(false);
      return true;
    } catch (reason) {
      setDialogError(extractErrorMessage(reason, "Could not add staff."));
      return false;
    }
    finally { setSaving(false); }
  };

  const openEditBranch = () => {
    if (!summary) return;
    setBranchDialogError(null);
    setBranchForm({
      branchName: summary.branch.branchName,
      branchCode: summary.branch.branchCode,
      type: summary.branch.type,
      emailId: summary.branch.emailId,
      phoneNumber: summary.branch.phoneNumber ?? "",
      logo: summary.branch.logo ?? null,
      logoUrl: summary.branch.logoUrl ?? null,
    });
    setEditBranchOpen(true);
  };

  const saveBranchDetails = async () => {
    setSavingBranch(true);
    setBranchDialogError(null);
    const { logoUrl, ...payload } = branchForm;
    try {
      const updated = await api<Branch>(`organisations/branches/update/${branchId}`, {
        method: "PUT",
        body: JSON.stringify({
          ...payload,
          phoneNumber: payload.phoneNumber.trim() || null,
          ...(payload.logo !== undefined ? { logo: payload.logo } : {}),
        }),
      });
      setSummary((current) =>
        current
          ? { ...current, branch: { ...updated, logoUrl: updated.logoUrl ?? logoUrl ?? null } }
          : current,
      );
      setBranchName(updated.branchName);
      setEditBranchOpen(false);
      setStaffNotice("Branch details updated.");
    } catch (reason) {
      setBranchDialogError(extractErrorMessage(reason, "Could not update branch."));
    } finally {
      setSavingBranch(false);
    }
  };

  return <BranchWorkspace maxWidth={1200}>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
          <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">Dashboard</MuiLink>
          {!branchManager && <MuiLink component={Link} href={`/branches${contextQuery}`} underline="hover" color="inherit">Branches</MuiLink>}
          {branchName && <Typography color="text.primary">{branchName}</Typography>}
      </Breadcrumbs>
      {(error || (!staffView && summaryError)) && <Alert severity="error" sx={{ mt: 2 }}>{error ?? summaryError}</Alert>}
      {!staffView && !summary && !summaryError && <PanelLoading padding={12} />}
      {staffView && <PageHeader title={branchName ? `Staff at ${branchName}` : "Staff"} />}
      {(!staffView && summary) && <PageHeader title={summary.branch.branchName} subtitle={`Branch code: ${summary.branch.branchCode}`} action={<StatusChip status={summary.branch.status} />} />}
      {(staffView || summary) && <>
        {!staffView && summary ? <><Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mb: 3 }}>
          <StatCard icon={<GroupsOutlined />} label="Staff" value={summary.staffCount} onClick={() => branchManager ? router.push(`/staff${contextQuery}`) : setStaffView(true)} />
          <StatCard icon={<SchoolOutlined />} label="Students" value={summary.studentCount} />
          <StatCard icon={<ApartmentOutlined />} label="Classes" value={(summary.classCount ?? summary.classes?.length ?? 0)} />
        </Stack>
        <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px", mb: 3 }}>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }}>
            <Stack direction="row" spacing={2} alignItems="center">
              <Avatar src={summary.branch.logoUrl ?? undefined} alt={summary.branch.branchName} sx={{ width: 48, height: 48, bgcolor: "primary.main" }}>
                <ApartmentOutlined />
              </Avatar>
              <Typography variant="h6" fontWeight={700}>Branch information</Typography>
            </Stack>
            {!branchManager && (
              <Button variant="outlined" size="small" startIcon={<EditOutlined />} onClick={openEditBranch}>
                Edit branch
              </Button>
            )}
          </Stack>
          <Divider sx={{ my: 2 }} />
          {!branchManager && (
            <Box sx={{ mb: 2.5 }}>
              <ImageUpload
                label="Branch logo"
                entityType="branch"
                entityId={branchId}
                value={summary.branch.logo}
                imageUrl={summary.branch.logoUrl}
                fallbackIcon={<ApartmentOutlined />}
                disabled={saving}
                onChange={(logo, previewUrl) => {
                  setSaving(true);
                  setError(null);
                  void api<Branch>(`organisations/branches/update/${branchId}`, {
                    method: "PUT",
                    body: JSON.stringify({ logo }),
                  })
                    .then((updated) => {
                      setSummary((current) =>
                        current
                          ? { ...current, branch: { ...updated, logoUrl: updated.logoUrl ?? previewUrl ?? null } }
                          : current,
                      );
                      setStaffNotice(logo ? "Branch logo updated." : "Branch logo removed.");
                    })
                    .catch((reason: unknown) => {
                      setError(extractErrorMessage(reason, "Could not update branch logo."));
                    })
                    .finally(() => setSaving(false));
                }}
              />
            </Box>
          )}
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 3 }}><Box><Typography variant="caption" color="text.secondary">EMAIL</Typography><Typography sx={{ overflowWrap: "anywhere" }}>{summary.branch.emailId}</Typography></Box><Box><Typography variant="caption" color="text.secondary">PHONE</Typography><Typography>{summary.branch.phoneNumber || "Not provided"}</Typography></Box></Box>
        </Paper>
        {!branchManager && <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
          <Typography variant="h6" fontWeight={700}>Classes</Typography>
          {summary.classes?.length ? <List disablePadding>{summary.classes.map((item) => <ListItem key={item.id} divider><ListItemText primary={item.className} secondary={`Class code: ${item.classCode}`} /></ListItem>)}</List> : <Typography color="text.secondary" sx={{ py: 3 }}>No classes are linked to this branch yet.</Typography>}
        </Paper>}
        </> : <>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 2, mb: 2 }}>
            <Button onClick={() => branchManager ? router.push(`/dashboard${contextQuery}`) : setStaffView(false)}>Back to branch</Button>
            <Button variant="contained" disabled={staffLoading || !branchName} onClick={() => { setDialogError(null); setAddDialogOpen(true); }}>Add staff</Button>
          </Stack>
          <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
            {roleError && <Alert severity="error" sx={{ mb: 2 }}>{roleError}</Alert>}
            <TextField select size="small" label="Branch role" value={roleId} disabled={rolesLoading || Boolean(roleError)}
              slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
              onChange={(event) => { setRoleId(event.target.value); setPage(0); }} sx={{ minWidth: 220, mb: 2 }}>
              <MenuItem value="">All roles</MenuItem>
              {branchRoles.map((role) => <MenuItem key={role.id} value={role.id}>{role.name}</MenuItem>)}
            </TextField>
            {staffLoading ? <PanelLoading padding={4} /> : staff.length ? <List disablePadding>{staff.map((person) => <StaffListRow key={person.id} person={person} branches={branches} disabled={saving}
              branchScoped={branchManager}
              onDesignationChange={(member, designation) => { if (designation !== member.designation) void updateStaff(member, { designation }); }}
              onBranchChange={(member, branchId) => void updateStaff(member, { branchId })}
              onStatusChange={(member, status) => void updateStaff(member, { status })} />)}</List> : !error && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>{roleId ? "No staff in this branch have this role." : "No staff are assigned to this branch."}</Typography>}
            <TablePagination component="div" count={total} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[5, 10, 25, 50]}
              onPageChange={(_, next) => setPage(next)}
              onRowsPerPageChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }} />
          </Paper>
        </>}
      </>}
    {branchName && addDialogOpen && <AddStaffDialog branchId={branchId} existingStaffOrgId={branchManager ? undefined : orgId} open={addDialogOpen} branchName={branchName} branchRoles={branchRoles}
      rolesLoading={rolesLoading} saving={saving} error={dialogError || roleError || null}
      onClose={() => setAddDialogOpen(false)} onSave={addStaff} />}
    {!branchManager && (
      <BranchFormDialog
        open={editBranchOpen}
        mode="edit"
        branchId={branchId}
        form={branchForm}
        onChange={setBranchForm}
        saving={savingBranch}
        error={branchDialogError}
        onClose={() => setEditBranchOpen(false)}
        onSave={() => void saveBranchDetails()}
      />
    )}
    <Snackbar open={Boolean(staffNotice)} autoHideDuration={3500} onClose={() => setStaffNotice("")} message={staffNotice} />
  </BranchWorkspace>;
}
