"use client";

import type { Dispatch, ReactElement, SetStateAction } from "react";
import Link from "next/link";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import PersonAddOutlined from "@mui/icons-material/PersonAddOutlined";
import SupervisorAccountOutlined from "@mui/icons-material/SupervisorAccountOutlined";
import { ImageUpload } from "@/components/common/image-upload";
import type { Branch, Staff } from "@/types/domain";

export interface OrganisationFormValues {
  name: string;
  tagline: string;
  type: number;
  emailId: string;
  phoneNumber: string;
  logo: string | null;
  logoUrl: string | null;
}

export function EditOrganisationDialog({
  open,
  orgId,
  form,
  setForm,
  saving,
  uploadingLogo,
  setUploadingLogo,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  orgId?: string;
  form: OrganisationFormValues;
  setForm: Dispatch<SetStateAction<OrganisationFormValues>>;
  saving: boolean;
  uploadingLogo: boolean;
  setUploadingLogo: (uploading: boolean) => void;
  error: string | null;
  onClose: () => void;
  onSave: () => void;
}): ReactElement {
  return (
    <Dialog open={open} onClose={() => !saving && !uploadingLogo && onClose()} fullWidth maxWidth="sm">
      <DialogTitle component="div" sx={{ pb: 1 }}>
        <Typography variant="h6" component="h2" fontWeight={700}>
          Edit organisation
        </Typography>
        <DialogContentText sx={{ mt: 0.5 }}>Update your institute details and logo.</DialogContentText>
      </DialogTitle>
      <DialogContent dividers sx={{ pt: 3, pb: 3 }}>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <ImageUpload
            label="Organisation logo"
            entityType="organisation"
            entityId={orgId}
            value={form.logo}
            imageUrl={form.logoUrl}
            fallbackIcon={<ApartmentOutlined />}
            disabled={saving}
            onUploadingChange={setUploadingLogo}
            onChange={(logo, logoUrl) => setForm((current) => ({ ...current, logo, logoUrl: logoUrl ?? null }))}
          />
          <TextField
            required
            label="Organisation name"
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
          />
          <TextField
            label="Tagline"
            value={form.tagline}
            onChange={(event) => setForm((current) => ({ ...current, tagline: event.target.value }))}
          />
          <TextField
            select
            label="Organisation type"
            value={form.type}
            onChange={(event) => setForm((current) => ({ ...current, type: Number(event.target.value) }))}
          >
            <MenuItem value={1}>School</MenuItem>
            <MenuItem value={2}>Coaching</MenuItem>
          </TextField>
          <TextField
            required
            type="email"
            label="Email"
            value={form.emailId}
            onChange={(event) => setForm((current) => ({ ...current, emailId: event.target.value }))}
          />
          <TextField
            label="Phone number"
            value={form.phoneNumber}
            onChange={(event) => setForm((current) => ({ ...current, phoneNumber: event.target.value }))}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button onClick={onClose} disabled={saving || uploadingLogo}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={onSave}
          disabled={saving || uploadingLogo || !form.name.trim() || !form.emailId.trim()}
        >
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function BranchCreatedDialog({
  branch,
  contextQuery,
  onClose,
  onAppointManager,
  onAddStaff,
}: {
  branch: Branch | null;
  contextQuery: string;
  onClose: () => void;
  onAppointManager: (branchId: string) => void;
  onAddStaff: (branchId: string) => void;
}): ReactElement {
  return (
    <Dialog open={Boolean(branch)} onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="branch-created-title">
      <DialogTitle id="branch-created-title">
        {branch ? `${branch.branchName} created` : "Branch created"}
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
              if (!branch) return;
              onClose();
              onAppointManager(branch.id);
            }}
          >
            Appoint Branch Manager
          </Button>
          <Button
            variant="outlined"
            startIcon={<PersonAddOutlined />}
            onClick={() => {
              if (!branch) return;
              onClose();
              onAddStaff(branch.id);
            }}
          >
            Add Teachers &amp; Staff
          </Button>
          {branch && (
            <Button
              variant="outlined"
              component={Link}
              href={`/branches/${branch.id}${contextQuery}`}
              onClick={onClose}
            >
              View Branch
            </Button>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Do This Later</Button>
      </DialogActions>
    </Dialog>
  );
}

export function EditStaffDialog({
  staff,
  branches,
  designation,
  setDesignation,
  branchId,
  setBranchId,
  saving,
  onClose,
  onSave,
}: {
  staff: Staff | null;
  branches: Branch[];
  designation: string;
  setDesignation: (value: string) => void;
  branchId: string;
  setBranchId: (value: string) => void;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
}): ReactElement {
  return (
    <Dialog
      open={Boolean(staff)}
      onClose={() => !saving && onClose()}
      maxWidth="xs"
      fullWidth
      aria-labelledby="edit-staff-title"
    >
      <DialogTitle id="edit-staff-title">
        Edit Designation{staff ? ` · ${staff.firstName} ${staff.lastName}` : ""}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            required
            fullWidth
            label="Designation"
            value={designation}
            onChange={(event) => setDesignation(event.target.value)}
          />
          <TextField
            select
            fullWidth
            label="Primary branch"
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            <MenuItem value="">No primary branch</MenuItem>
            {branches.map((branch) => (
              <MenuItem key={branch.id} value={branch.id}>
                {branch.branchName}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" disabled={saving || !designation.trim()} onClick={onSave}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function DeactivateStaffDialog({
  staff,
  saving,
  onClose,
  onConfirm,
}: {
  staff: Staff | null;
  saving: boolean;
  onClose: () => void;
  onConfirm: (staff: Staff) => void;
}): ReactElement {
  return (
    <Dialog
      open={Boolean(staff)}
      onClose={() => !saving && onClose()}
      maxWidth="xs"
      fullWidth
      aria-labelledby="deactivate-staff-title"
    >
      <DialogTitle id="deactivate-staff-title">Deactivate staff member?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {staff
            ? `${staff.firstName} ${staff.lastName} will be marked inactive and will lose access until reactivated.`
            : ""}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={saving}
          onClick={() => staff && onConfirm(staff)}
        >
          Deactivate
        </Button>
      </DialogActions>
    </Dialog>
  );
}
