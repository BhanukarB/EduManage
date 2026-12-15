"use client";

import { PanelLoading } from "@/components/common/panel-loading";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Alert, Avatar, Box, Breadcrumbs, Button, Collapse, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, Link as MuiLink, List, ListItem, ListItemText, MenuItem, Paper, Snackbar, Stack, TablePagination, TextField, Typography } from "@mui/material";
import AccessTimeOutlined from "@mui/icons-material/AccessTimeOutlined";
import AddOutlined from "@mui/icons-material/AddOutlined";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import PersonAddOutlined from "@mui/icons-material/PersonAddOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { BranchFormDialog, type BranchFormValues } from "@/components/branch/branch-form-dialog";
import { api, captureActiveApiContext, extractErrorMessage, readApi } from "@/lib/api";
import type { Branch, Role, Staff } from "@/types/domain";
import type { AddStaffForm, ExistingStaffAssignment } from "@/features/staff/add-staff-dialog";
const AddStaffDialog = dynamic(() => import("@/features/staff/add-staff-dialog").then((mod) => mod.AddStaffDialog));
import { updateStaffMember, type StaffChanges } from "@/features/staff/staff-api";
import { StaffListRow } from "@/components/common/staff-list-row";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { StatusChip } from "@/components/common/status-chip";
import { orgTypeLabel, permissionLabel } from "@/lib/formatters";
import { useRouter, useSearchParams } from "next/navigation";
import { useActiveContextQuery } from "@/lib/active-context";
import Link from "next/link";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { readBranchIdentity, readBranchSummary, type BranchSummary } from "./branch-data";

type BranchOption = Pick<Branch, "id" | "branchName">;
export function BranchDetailsPage({ orgId, branchId, branchManager = false, initialStaffView = false }: { orgId: string; branchId: string; branchManager?: boolean; initialStaffView?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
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
  const [staffView, setStaffView] = useState(initialStaffView || searchParams.get("view") === "staff");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [actionDismissed, setActionDismissed] = useState(false);
  const [defaultRoleId, setDefaultRoleId] = useState<string>("");
  const [pendingDeactivate, setPendingDeactivate] = useState<Staff | null>(null);
  const [branchInfoOpen, setBranchInfoOpen] = useState(false);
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

  const teacherRole = branchRoles.find((role) => role.name === "teacher");
  const actionParam = searchParams.get("action");
  const autoOpenAdd = Boolean(branchManager && staffView && !rolesLoading && !actionDismissed && (actionParam === "add-teacher" || actionParam === "add"));
  const effectiveAddOpen = addDialogOpen || autoOpenAdd;
  const effectiveDefaultRoleId = addDialogOpen
    ? defaultRoleId
    : actionParam === "add-teacher"
      ? (teacherRole?.id ?? "")
      : "";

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
    const requestContext = captureActiveApiContext();
    setSaving(true); setDialogError(null);
    try {
      if ("userId" in staffForm) {
        await api("rbac/assignments", { method: "PUT", body: JSON.stringify({ ...staffForm, branchId }) }, undefined, requestContext);
      } else {
        await api<Staff>("organisations/staff/add", { method: "POST", body: JSON.stringify({ ...staffForm, branchId, phoneNumber: staffForm.phoneNumber || null }) }, undefined, requestContext);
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

  const withQueryParam = (key: string, value: string): string => {
    const params = new URLSearchParams(contextQuery.startsWith("?") ? contextQuery.slice(1) : contextQuery);
    params.set(key, value);
    return `?${params.toString()}`;
  };

  return <BranchWorkspace maxWidth={1200}>
      {(!branchManager || staffView) && (
        <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
          <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">Home</MuiLink>
          {!branchManager && <MuiLink component={Link} href={`/branches${contextQuery}`} underline="hover" color="inherit">Branches</MuiLink>}
          {branchManager && staffView ? (
            <Typography color="text.primary">Teachers &amp; Staff</Typography>
          ) : branchName ? (
            <Typography color="text.primary">{branchName}</Typography>
          ) : null}
        </Breadcrumbs>
      )}
      {(error || (!staffView && summaryError)) && <Alert severity="error" sx={{ mt: 2 }}>{error ?? summaryError}</Alert>}
      {!staffView && !summary && !summaryError && <PanelLoading padding={12} />}
      {staffView && <PageHeader title={branchManager ? "Teachers & Staff" : branchName ? `Staff at ${branchName}` : "Staff"} subtitle={branchManager && branchName ? branchName : undefined} />}
      {(!staffView && summary) && <PageHeader title={summary.branch.branchName} subtitle={branchManager ? orgTypeLabel(summary.branch.type) : `Branch code: ${summary.branch.branchCode}`} action={<StatusChip status={summary.branch.status} />} />}
      {(staffView || summary) && <>
        {!staffView && summary ? <><Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mb: 3 }}>
          <StatCard icon={<BadgeOutlined />} label="Students" value={summary.studentCount} onClick={branchManager ? () => router.push(`/students${contextQuery}`) : undefined} />
          <StatCard icon={<GroupsOutlined />} label={branchManager ? "Teachers & Staff" : "Staff"} value={summary.staffCount} onClick={() => branchManager ? router.push(`/staff${contextQuery}`) : setStaffView(true)} />
          <StatCard icon={<SchoolOutlined />} label="Classes" value={(summary.classCount ?? summary.classes?.length ?? 0)} onClick={branchManager ? () => router.push(`/classes${contextQuery}`) : undefined} />
        </Stack>
        {branchManager ? (
          <>
            <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px", mb: 3 }}>
              <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Quick actions</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Common tasks for managing {summary.branch.branchName}
              </Typography>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)" }, gap: 1.5 }}>
                {[
                  { label: "Add Student", href: `/students${withQueryParam("action", "add")}`, icon: <PersonAddOutlined /> },
                  { label: "Add Teacher / Staff", href: `/staff${withQueryParam("action", "add-teacher")}`, icon: <GroupsOutlined /> },
                  { label: "Add Class", href: `/classes${withQueryParam("action", "add")}`, icon: <AddOutlined /> },
                  ...(summary.branch.type === 1 ? [{ label: "Assign Teacher", href: `/timings${contextQuery}`, icon: <SchoolOutlined /> }] : []),
                  { label: "Manage Syllabus", href: `/subjects${withQueryParam("tab", "syllabus")}`, icon: <MenuBookOutlined /> },
                  { label: "Set Class Timings", href: `/timings${contextQuery}`, icon: <AccessTimeOutlined /> },
                ].map((action) => (
                  <Button
                    key={action.label}
                    component={Link}
                    href={action.href}
                    variant="outlined"
                    startIcon={action.icon}
                    sx={{ justifyContent: "flex-start", py: 1.5, px: 2, textTransform: "none", fontWeight: 600 }}
                  >
                    {action.label}
                  </Button>
                ))}
              </Box>
            </Paper>
            <Paper variant="outlined" sx={{ p: { xs: 2, md: 2.5 }, borderRadius: "12px" }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  <Avatar src={summary.branch.logoUrl ?? undefined} alt={summary.branch.branchName} sx={{ width: 40, height: 40, bgcolor: "primary.main" }}>
                    <ApartmentOutlined />
                  </Avatar>
                  <Box>
                    <Typography variant="subtitle1" fontWeight={700}>Branch details</Typography>
                    <Typography variant="caption" color="text.secondary">Code: {summary.branch.branchCode}</Typography>
                  </Box>
                </Stack>
                <Button
                  size="small"
                  endIcon={<ExpandMoreOutlined sx={{ transform: branchInfoOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />}
                  onClick={() => setBranchInfoOpen((prev) => !prev)}
                  sx={{ textTransform: "none" }}
                >
                  {branchInfoOpen ? "Hide details" : "Show details"}
                </Button>
              </Stack>
              <Collapse in={branchInfoOpen}>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr 1fr" }, gap: 2 }}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">BRANCH CODE</Typography>
                    <Typography>{summary.branch.branchCode}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">EMAIL</Typography>
                    <Typography sx={{ overflowWrap: "anywhere" }}>{summary.branch.emailId}</Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary">PHONE</Typography>
                    <Typography>{summary.branch.phoneNumber || "Not provided"}</Typography>
                  </Box>
                </Box>
              </Collapse>
            </Paper>
          </>
        ) : (
          <>
            <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px", mb: 3 }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }}>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Avatar src={summary.branch.logoUrl ?? undefined} alt={summary.branch.branchName} sx={{ width: 48, height: 48, bgcolor: "primary.main" }}>
                    <ApartmentOutlined />
                  </Avatar>
                  <Typography variant="h6" fontWeight={700}>Branch information</Typography>
                </Stack>
                <Button variant="outlined" size="small" startIcon={<EditOutlined />} onClick={openEditBranch}>
                  Edit Details
                </Button>
              </Stack>
              <Divider sx={{ my: 2 }} />
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 3 }}><Box><Typography variant="caption" color="text.secondary">EMAIL</Typography><Typography sx={{ overflowWrap: "anywhere" }}>{summary.branch.emailId}</Typography></Box><Box><Typography variant="caption" color="text.secondary">PHONE</Typography><Typography>{summary.branch.phoneNumber || "Not provided"}</Typography></Box></Box>
            </Paper>
            <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
              <Typography variant="h6" fontWeight={700}>Classes</Typography>
              {summary.classes?.length ? <List disablePadding>{summary.classes.map((item) => <ListItem key={item.id} divider><ListItemText primary={item.className} secondary={`Class code: ${item.classCode}`} /></ListItem>)}</List> : <Typography color="text.secondary" sx={{ py: 3 }}>No classes are linked to this branch yet.</Typography>}
            </Paper>
          </>
        )}
        </> : <>
          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "center" }} spacing={1.5} sx={{ mt: 2, mb: 2 }}>
            <Button onClick={() => branchManager ? router.push(`/dashboard${contextQuery}`) : setStaffView(false)} sx={{ alignSelf: "flex-start" }}>
              {branchManager ? "Back to Home" : "Back to branch"}
            </Button>
            <Stack direction="row" spacing={1} flexWrap="wrap">
              {branchManager && (
                <Button variant="contained" disabled={staffLoading || !branchName || rolesLoading} onClick={() => { setDialogError(null); setDefaultRoleId(teacherRole?.id ?? ""); setAddDialogOpen(true); }}>
                  Add Teacher
                </Button>
              )}
              <Button variant={branchManager ? "outlined" : "contained"} disabled={staffLoading || !branchName} onClick={() => { setDialogError(null); setDefaultRoleId(""); setAddDialogOpen(true); }}>
                Add Staff
              </Button>
            </Stack>
          </Stack>
          <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
            {roleError && <Alert severity="error" sx={{ mb: 2 }}>{roleError}</Alert>}
            <TextField select size="small" label={branchManager ? "Role" : "Branch role"} value={roleId} disabled={rolesLoading || Boolean(roleError)}
              slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
              onChange={(event) => { setRoleId(event.target.value); setPage(0); }} sx={{ minWidth: 220, mb: 2 }}>
              <MenuItem value="">All roles</MenuItem>
              {branchRoles.map((role) => <MenuItem key={role.id} value={role.id}>{permissionLabel(role.name)}</MenuItem>)}
            </TextField>
            {staffLoading ? <PanelLoading padding={4} /> : staff.length ? <List disablePadding>{staff.map((person) => <StaffListRow key={person.id} person={person} branches={branches} disabled={saving}
              branchScoped={branchManager}
              onDesignationChange={(member, designation) => { if (designation !== member.designation) void updateStaff(member, { designation }); }}
              onBranchChange={(member, branchId) => void updateStaff(member, { branchId })}
              onStatusChange={(member, status) => {
                if (branchManager && status === 0) {
                  setPendingDeactivate(member);
                } else {
                  void updateStaff(member, { status });
                }
              }} />)}</List> : !error && <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>{roleId ? "No staff in this branch have this role." : "No staff are assigned to this branch."}</Typography>}
            <TablePagination component="div" count={total} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[5, 10, 25, 50]}
              onPageChange={(_, next) => setPage(next)}
              onRowsPerPageChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }} />
          </Paper>
        </>}
      </>}
    {branchName && effectiveAddOpen && <AddStaffDialog branchId={branchId} existingStaffOrgId={branchManager ? undefined : orgId} open={effectiveAddOpen} branchName={branchName} branchRoles={branchRoles}
      defaultRoleId={effectiveDefaultRoleId} rolesLoading={rolesLoading} saving={saving} error={dialogError || roleError || null}
      onClose={() => { setAddDialogOpen(false); setActionDismissed(true); }} onSave={async (form) => { const ok = await addStaff(form); if (ok) setActionDismissed(true); return ok; }} />}
    <Dialog open={Boolean(pendingDeactivate)} onClose={() => !saving && setPendingDeactivate(null)} maxWidth="xs" fullWidth aria-labelledby="deactivate-staff-title">
      <DialogTitle id="deactivate-staff-title">Deactivate staff member?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {pendingDeactivate ? `${pendingDeactivate.firstName} ${pendingDeactivate.lastName} will be marked inactive and will no longer be able to access branch activities.` : ""}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setPendingDeactivate(null)} disabled={saving}>Cancel</Button>
        <Button
          variant="contained"
          color="error"
          disabled={saving}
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
