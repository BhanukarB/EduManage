"use client";

import { useState, type Dispatch, type ReactElement, type SetStateAction } from "react";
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
import { ImageUpload } from "@/components/common/image-upload";

export interface BranchFormValues {
  branchName: string;
  branchCode: string;
  type: number;
  emailId: string;
  phoneNumber: string;
  logo: string | null;
  logoUrl: string | null;
}

interface BranchFormDialogProps {
  open: boolean;
  mode: "create" | "edit";
  branchId?: string;
  form: BranchFormValues;
  onChange: Dispatch<SetStateAction<BranchFormValues>>;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: () => void;
}

export function BranchFormDialog({
  open,
  mode,
  branchId,
  form,
  onChange,
  saving,
  error,
  onClose,
  onSave,
}: BranchFormDialogProps): ReactElement {
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const isEdit = mode === "edit";
  const busy = saving || uploadingLogo;
  const invalid = !form.branchName.trim() || !form.branchCode.trim() || !form.emailId.trim();

  return (
    <Dialog open={open} onClose={() => !busy && onClose()} fullWidth maxWidth="sm">
      <DialogTitle component="div" sx={{ pb: 1 }}>
        <Typography variant="h6" component="h2" fontWeight={700}>
          {isEdit ? "Edit branch" : "Add branch"}
        </Typography>
        <DialogContentText sx={{ mt: 0.5 }}>
          {isEdit ? "Update branch details and logo." : "Add a new branch to your organisation."}
        </DialogContentText>
      </DialogTitle>
      <DialogContent dividers sx={{ pt: 3, pb: 3 }}>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          <ImageUpload
            label="Branch logo"
            entityType="branch"
            entityId={isEdit ? branchId : undefined}
            value={form.logo}
            imageUrl={form.logoUrl}
            fallbackIcon={<ApartmentOutlined />}
            disabled={saving}
            onUploadingChange={setUploadingLogo}
            onChange={(logo, logoUrl) => onChange((current) => ({ ...current, logo, logoUrl: logoUrl ?? null }))}
          />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              required
              label="Branch name"
              value={form.branchName}
              onChange={(event) => onChange((current) => ({ ...current, branchName: event.target.value }))}
              fullWidth
            />
            <TextField
              required
              label="Branch code"
              value={form.branchCode}
              onChange={(event) => onChange((current) => ({ ...current, branchCode: event.target.value }))}
              fullWidth
            />
          </Stack>
          <TextField
            select
            label="Branch type"
            value={form.type}
            onChange={(event) => onChange((current) => ({ ...current, type: Number(event.target.value) }))}
          >
            <MenuItem value={1}>School</MenuItem>
            <MenuItem value={2}>Coaching</MenuItem>
          </TextField>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              required
              type="email"
              label="Email"
              value={form.emailId}
              onChange={(event) => onChange((current) => ({ ...current, emailId: event.target.value }))}
              fullWidth
            />
            <TextField
              label="Phone number"
              value={form.phoneNumber}
              onChange={(event) => onChange((current) => ({ ...current, phoneNumber: event.target.value }))}
              fullWidth
            />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={onSave} disabled={busy || invalid}>
          {saving ? (isEdit ? "Saving…" : "Adding…") : isEdit ? "Save branch" : "Add branch"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
