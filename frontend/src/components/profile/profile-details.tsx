"use client";

import { useEffect, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import {
  Alert, Avatar, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, IconButton, InputAdornment, Stack, TextField, Typography,
} from "@mui/material";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import LockResetOutlined from "@mui/icons-material/LockResetOutlined";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { SignOutButton } from "@/components/sign-out-button";
import { ImageUpload } from "@/components/common/image-upload";
import { api, extractErrorMessage } from "@/lib/api";

interface Person {
  firstName: string;
  middleName?: string | null;
  lastName: string;
}

interface UserProfile extends Person {
  id: string;
  emailId: string;
  phoneNumber: string | null;
  profileImage?: string | null;
  profileImageUrl?: string | null;
  organisationName: string | null;
  branchName?: string | null;
  joiningDate: string | null;
  guardians?: (Person & { relation: string })[];
}

function fullName(person: Person): string {
  return [person.firstName, person.middleName, person.lastName].filter(Boolean).join(" ");
}

function Detail({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="dt" variant="caption" color="text.secondary">{label}</Typography>
      <Typography component="dd" sx={{ m: 0, overflowWrap: "anywhere" }}>{children}</Typography>
    </Box>
  );
}

export function ProfileDetails({ onClose }: { onClose: () => void }): ReactElement {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");
  const [draftImageKey, setDraftImageKey] = useState<string | null | undefined>(undefined);
  const [draftImageUrl, setDraftImageUrl] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSavedMessage, setPasswordSavedMessage] = useState("");

  useEffect(() => {
    let active = true;
    api<UserProfile>("users/me").then(user => {
      if (active) setProfile(user);
    }).catch((reason: unknown) => {
      if (active) setError(extractErrorMessage(reason, "Could not load your profile."));
    });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    const phoneNumber = phone.trim();
    if (phoneNumber && !/^(?:[0-9]{10}|\+[1-9][0-9]{7,14})$/.test(phoneNumber)) {
      setInvalid(true);
      return;
    }
    const payload: { phoneNumber?: string; profileImage?: string | null } = {};
    if (phoneNumber) payload.phoneNumber = phoneNumber;
    if (draftImageKey !== undefined && draftImageKey !== (profile?.profileImage ?? null)) {
      payload.profileImage = draftImageKey;
    }
    if (Object.keys(payload).length === 0) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await api<{ phoneNumber?: string; profileImage?: string | null; profileImageUrl?: string | null }>("users/me", {
        method: "PATCH", body: JSON.stringify(payload),
      });
      setProfile(current => current && {
        ...current,
        ...(updated.phoneNumber !== undefined ? { phoneNumber: updated.phoneNumber } : {}),
        ...(updated.profileImage !== undefined ? { profileImage: updated.profileImage } : {}),
        ...(updated.profileImageUrl !== undefined ? { profileImageUrl: updated.profileImageUrl } : {}),
      });
      setEditing(false);
      setSaved(true);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not update your profile."));
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError("");
    setPasswordSavedMessage("");

    if (!currentPassword) {
      setError("Please enter your current password.");
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 72) {
      setError("New password must be between 8 and 72 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const result = await api<{ updated: boolean; message: string }>("users/update-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setChangingPassword(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowPasswords(false);
      setPasswordSavedMessage(result.message || "Your password has been updated successfully.");
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not update your password."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="profile-title"
      slotProps={{ paper: { sx: { m: { xs: 2, sm: 4 }, width: { xs: "calc(100% - 32px)", sm: "100%" } } } }}>
      <DialogTitle id="profile-title" sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        Your profile
        <IconButton aria-label="Close profile" onClick={onClose} disabled={saving}><CloseOutlined /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          {saved && <Alert severity="success">Profile updated.</Alert>}
          {passwordSavedMessage && <Alert severity="success">{passwordSavedMessage}</Alert>}
          {profile ? <>
            <Stack direction="row" spacing={2} alignItems="center">
              <Avatar src={profile.profileImageUrl ?? undefined} alt={fullName(profile)} sx={{ bgcolor: "primary.main", width: 48, height: 48 }}>
                {profile.firstName.charAt(0).toUpperCase()}
              </Avatar>
              <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <Typography variant="h6">{fullName(profile)}</Typography>
                <Typography variant="body2" color="text.secondary">{profile.emailId}</Typography>
              </Box>
            </Stack>
            <Divider />
            <Box component="dl" sx={{ m: 0, display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
              {!editing && <Detail label="Phone number">{profile.phoneNumber || "Not provided"}</Detail>}
              <Detail label="Organisation">{profile.organisationName || "Not assigned"}</Detail>
              {profile.branchName !== undefined && <Detail label="Branch">{profile.branchName || "Not assigned"}</Detail>}
              <Detail label="Joining date">{profile.joiningDate
                ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(profile.joiningDate))
                : "Not available"}</Detail>
              {profile.guardians && <Detail label="Student guardians">
                {profile.guardians.map(g => `${fullName(g)} (${g.relation})`).join(", ") || "None listed"}
              </Detail>}
            </Box>
            {editing && <Box component="form" id="profile-phone" noValidate onSubmit={save}>
              <Stack spacing={2.5}>
                <ImageUpload
                  label="Profile photo"
                  entityType="user"
                  entityId={profile.id}
                  value={draftImageKey}
                  imageUrl={draftImageUrl}
                  fallbackText={profile.firstName}
                  disabled={saving}
                  onUploadingChange={setUploadingImage}
                  onChange={(key, previewUrl) => {
                    setDraftImageKey(key);
                    setDraftImageUrl(previewUrl ?? null);
                  }}
                />
                <TextField autoFocus fullWidth type="tel" autoComplete="tel" label="Phone number"
                  value={phone} disabled={saving} error={invalid}
                  helperText={invalid ? "Enter 10 digits or + followed by 8–15 digits, starting with 1–9." : "For example, 9876543210 or +919876543210."}
                  onChange={event => { setPhone(event.target.value); setInvalid(false); }} />
              </Stack>
            </Box>}
            {changingPassword && <Box component="form" id="profile-password" noValidate onSubmit={savePassword}>
              <Stack spacing={2}>
                <Typography variant="subtitle2" fontWeight={600}>Change password</Typography>
                <TextField
                  autoFocus
                  fullWidth
                  required
                  label="Current password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="current-password"
                  value={currentPassword}
                  disabled={saving}
                  onChange={event => setCurrentPassword(event.target.value)}
                  slotProps={{
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            aria-label={showPasswords ? "Hide passwords" : "Show passwords"}
                            onClick={() => setShowPasswords(prev => !prev)}
                            edge="end"
                          >
                            {showPasswords ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
                <TextField
                  fullWidth
                  required
                  label="New password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  disabled={saving}
                  helperText="Use 8 to 72 characters."
                  onChange={event => setNewPassword(event.target.value)}
                />
                <TextField
                  fullWidth
                  required
                  label="Confirm new password"
                  type={showPasswords ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  disabled={saving}
                  onChange={event => setConfirmPassword(event.target.value)}
                />
              </Stack>
            </Box>}
          </> : !error && <Typography role="status">Loading your profile…</Typography>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ justifyContent: "space-between", flexWrap: "wrap", gap: 1, px: 2, py: 1.5 }}>
        <SignOutButton />
        {profile && (editing ? (
          <Stack direction="row" spacing={1}>
            <Button key="cancel-edit" type="button" variant="text" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>Cancel</Button>
            <Button key="save" type="submit" form="profile-phone" variant="contained" disabled={saving || uploadingImage}>{saving ? "Saving…" : "Save changes"}</Button>
          </Stack>
        ) : changingPassword ? (
          <Stack direction="row" spacing={1}>
            <Button key="cancel-pw" type="button" variant="text" disabled={saving} onClick={() => {
              setChangingPassword(false);
              setCurrentPassword("");
              setNewPassword("");
              setConfirmPassword("");
              setError("");
            }}>Cancel</Button>
            <Button key="save-pw" type="submit" form="profile-password" variant="contained" disabled={saving}>{saving ? "Updating…" : "Update password"}</Button>
          </Stack>
        ) : (
          <Stack direction="row" spacing={1}>
            <Button key="change-pw" type="button" variant="outlined" startIcon={<LockResetOutlined />} onClick={() => {
              setError("");
              setSaved(false);
              setPasswordSavedMessage("");
              setChangingPassword(true);
            }}>Change password</Button>
            <Button key="edit" type="button" variant="outlined" startIcon={<EditOutlined />} onClick={event => {
              event.preventDefault();
              setPhone(profile.phoneNumber ?? "");
              setDraftImageKey(profile.profileImage ?? null);
              setDraftImageUrl(profile.profileImageUrl ?? null);
              setSaved(false);
              setPasswordSavedMessage("");
              setError("");
              setEditing(true);
            }}>Edit profile</Button>
          </Stack>
        ))}
      </DialogActions>
    </Dialog>
  );
}
