"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, Stack, Tab, Tabs, TextField, Typography } from "@mui/material";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { useRegisterUnsavedChanges } from "@/lib/active-context";
import { permissionLabel } from "@/lib/formatters";
import type { Branch, Role, Staff } from "@/types/domain";

export interface AddStaffForm {
  firstName: string;
  lastName: string;
  emailId: string;
  phoneNumber: string;
  designation: string;
  joiningDate: string;
  roleId: string;
}

export interface ExistingStaffAssignment {
  userId: string;
  roleId: string;
}

interface AddStaffDialogProps {
  existingStaffOrgId?: string;
  branchId: string;
  branches?: Array<Pick<Branch, "id" | "branchName">>;
  onBranchChange?: (branchId: string) => void;
  open: boolean;
  branchName: string;
  branchRoles: Role[];
  defaultRoleId?: string;
  rolesLoading: boolean;
  saving: boolean;
  error: string | null;
  title?: string;
  subtitle?: string;
  submitLabel?: string;
  onClose: () => void;
  onSave: (form: AddStaffForm | ExistingStaffAssignment) => Promise<boolean>;
}

function emptyStaffForm(defaultRoleId = ""): AddStaffForm {
  return {
    firstName: "",
    lastName: "",
    emailId: "",
    phoneNumber: "",
    designation: "",
    joiningDate: new Date().toISOString().slice(0, 10),
    roleId: defaultRoleId,
  };
}

export function AddStaffDialog({
  open,
  existingStaffOrgId,
  branchId,
  branches,
  onBranchChange,
  branchName,
  branchRoles,
  defaultRoleId = "",
  rolesLoading,
  saving,
  error,
  title,
  subtitle,
  submitLabel,
  onClose,
  onSave,
}: AddStaffDialogProps): ReactNode {
  const [form, setForm] = useState(() => emptyStaffForm(defaultRoleId));

  const [existing, setExisting] = useState(Boolean(existingStaffOrgId));
  const [people, setPeople] = useState<Staff[] | null>(null);
  const [person, setPerson] = useState<Staff | null>(null);
  const [assignments, setAssignments] = useState<Role[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [existingRoleId, setExistingRoleId] = useState(defaultRoleId);
  useRegisterUnsavedChanges(open && Boolean(form.firstName || form.lastName || form.emailId || person), "staff registration");

  useEffect(() => {
    if (!open || !existing || !existingStaffOrgId) return;
    let active = true;
    void readApi<Staff[]>("organisations/staff", 30_000).then(rows => {
      if (active) setPeople(rows.filter(row => row.status === 1));
    }).catch(reason => {
      if (active) setLoadError(extractErrorMessage(reason, "Could not load organisation staff."));
    });
    return () => { active = false; };
  }, [open, existing, existingStaffOrgId]);

  useEffect(() => {
    if (!open || !existing || !person || !branchId) return;
    let active = true;
    void api<Role[]>(`rbac/users/${person.userId}/roles`).then(rows => {
      if (active) {
        const branchAssigned = rows.filter(row => row.branchId === branchId);
        setAssignments(branchAssigned);
        if (defaultRoleId && !branchAssigned.some(assigned => assigned.id === defaultRoleId)) {
          setExistingRoleId(defaultRoleId);
        } else {
          setExistingRoleId("");
        }
      }
    }).catch(reason => {
      if (active) setLoadError(extractErrorMessage(reason, "Could not load assigned roles."));
    });
    return () => { active = false; };
  }, [open, existing, person, branchId, defaultRoleId]);

  const availableRoles = branchRoles.filter(role => !assignments?.some(assigned => assigned.id === role.id));
  const ready = Boolean(branchId) && (existing
    ? Boolean(person && assignments && availableRoles.some(role => role.id === existingRoleId))
    : Boolean(form.firstName.trim() && form.lastName.trim() && form.emailId.trim() && form.designation.trim() && form.joiningDate && form.roleId));

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} fullWidth maxWidth="sm">
      <DialogTitle component="div" sx={{ pb: 1 }}>
        <Typography variant="h6" component="h2" fontWeight={700}>
          {title ?? `Add staff to ${branchName}`}
        </Typography>
        <DialogContentText sx={{ mt: 0.5 }}>
          {subtitle ?? "Add a team member and assign their branch role."}
        </DialogContentText>
      </DialogTitle>
      <DialogContent dividers sx={{ pt: 3, pb: 3 }}><Stack spacing={2.5}>
        {branches && onBranchChange && (
          <TextField
            required
            select
            label="Select branch"
            value={branchId}
            disabled={saving}
            onChange={(event) => {
              onBranchChange(event.target.value);
              setAssignments(null);
              setExistingRoleId(defaultRoleId);
            }}
          >
            {branches.map((branch) => (
              <MenuItem key={branch.id} value={branch.id}>{branch.branchName}</MenuItem>
            ))}
          </TextField>
        )}
        {existingStaffOrgId && <Tabs aria-label="Staff source" value={existing ? "existing" : "new"} onChange={(_, mode: string) => {
          setExisting(mode === "existing");
          setPerson(null);
          setExistingRoleId(defaultRoleId);
          setLoadError("");
          setAssignments(null);
        }}>
          <Tab value="existing" label="Existing staff" disabled={saving} />
          <Tab value="new" label="New staff" disabled={saving} />
        </Tabs>}
        {(error || loadError) && <Alert severity="error">{error || loadError}</Alert>}
        {existing ? <>
          <Autocomplete options={people ?? []} value={person} loading={!people && !loadError} disabled={saving || !branchId}
            noOptionsText="No matching active staff in this organisation"
            getOptionKey={row => row.userId}
            getOptionLabel={row => `${row.firstName} ${row.lastName} (${row.emailId})`}
            isOptionEqualToValue={(option, value) => option.userId === value.userId}
            onChange={(_, value) => {
              setPerson(value);
              setAssignments(null);
              setExistingRoleId("");
              setLoadError("");
            }}
            renderInput={params => <TextField {...params} required label="Organisation staff member" />} />
          <TextField required select label="Role" value={existingRoleId} disabled={saving || rolesLoading || !branchId || !assignments || !availableRoles.length}
            helperText={assignments && !rolesLoading && !availableRoles.length ? "No additional branch roles are available for this person." : undefined}
            onChange={event => setExistingRoleId(event.target.value)}>
            {availableRoles.map(role => <MenuItem key={role.id} value={role.id}>{permissionLabel(role.name)}</MenuItem>)}
          </TextField>
        </> : <>
          <TextField required label="First name" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
          <TextField required label="Last name" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
          <TextField required type="email" label="Email" value={form.emailId} onChange={(event) => setForm({ ...form, emailId: event.target.value })} />
          <TextField label="Phone number" value={form.phoneNumber} onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })} />
          <TextField required label="Designation" value={form.designation} onChange={(event) => setForm({ ...form, designation: event.target.value })} />
          <TextField required select disabled={rolesLoading} label={existingStaffOrgId ? "Branch role" : "Role"} value={form.roleId} onChange={(event) => setForm({ ...form, roleId: event.target.value })}>
            {branchRoles.map((role) => <MenuItem key={role.id} value={role.id}>{permissionLabel(role.name)}</MenuItem>)}
          </TextField>
          <TextField required type="date" label="Joining date" InputLabelProps={{ shrink: true }} value={form.joiningDate} onChange={(event) => setForm({ ...form, joiningDate: event.target.value })} />
        </>}
      </Stack></DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}><Button onClick={() => onClose()} disabled={saving}>Cancel</Button><Button variant="contained" onClick={() => void onSave(existing && person ? { userId: person.userId, roleId: existingRoleId } : form)} disabled={saving || rolesLoading || !ready}>{submitLabel ?? "Add staff"}</Button></DialogActions>
    </Dialog>
  );
}
