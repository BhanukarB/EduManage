"use client";

import { useEffect, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import {
  Alert, Avatar, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, IconButton, InputAdornment, Stack, TextField, Typography,
} from "@mui/material";
import AccountTreeOutlined from "@mui/icons-material/AccountTreeOutlined";
import BusinessOutlined from "@mui/icons-material/BusinessOutlined";
import CalendarTodayOutlined from "@mui/icons-material/CalendarTodayOutlined";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import EditOutlined from "@mui/icons-material/EditOutlined";
import LockResetOutlined from "@mui/icons-material/LockResetOutlined";
import PeopleOutline from "@mui/icons-material/PeopleOutline";
import PhoneOutlined from "@mui/icons-material/PhoneOutlined";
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

interface DetailRowProps {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  muted?: boolean;
}

function DetailRow({ icon, label, children, muted = false }: DetailRowProps): ReactElement {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 2,
        px: 2,
        py: 1.375,
      }}
    >
      <Stack direction="row" spacing={1.25} alignItems="center" sx={{ color: "text.secondary", flexShrink: 0 }}>
        {icon}
        <Typography component="dt" variant="body2" color="text.secondary" fontWeight={500}>
          {label}
        </Typography>
      </Stack>
      <Typography
        component="dd"
        variant="body2"
        sx={{
          m: 0,
          fontWeight: 500,
          textAlign: "right",
          color: muted ? "text.disabled" : "text.primary",
          overflowWrap: "anywhere",
        }}
      >
        {children}
      </Typography>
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

  const dialogTitle = editing ? "Edit profile" : changingPassword ? "Change password" : "Your profile";

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="profile-title"
      slotProps={{
        paper: {
          sx: {
            m: { xs: 2, sm: 4 },
            width: { xs: "calc(100% - 32px)", sm: "100%" },
            overflow: "hidden",
          },
        },
      }}
    >
      <DialogTitle
        id="profile-title"
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 3,
          pt: 2.5,
          pb: 1.5,
          fontSize: "1.05rem",
          fontWeight: 700,
        }}
      >
        {dialogTitle}
        <IconButton
          aria-label="Close profile"
          onClick={onClose}
          disabled={saving}
          size="small"
          sx={{ color: "text.secondary", mr: -0.5 }}
        >
          <CloseOutlined fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ px: 3, pt: 1, pb: 2.5 }}>
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          {saved && <Alert severity="success">Profile updated.</Alert>}
          {passwordSavedMessage && <Alert severity="success">{passwordSavedMessage}</Alert>}

          {profile ? (
            <>
              <Stack direction="row" spacing={2} alignItems="center">
                <Avatar
                  src={profile.profileImageUrl ?? undefined}
                  alt={fullName(profile)}
                  sx={{
                    bgcolor: "primary.main",
                    width: 56,
                    height: 56,
                    fontSize: "1.25rem",
                    fontWeight: 700,
                    boxShadow: "0 0 0 3px rgba(27, 67, 112, 0.1)",
                  }}
                >
                  {profile.firstName.charAt(0).toUpperCase()}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.25, overflowWrap: "anywhere" }}>
                    {fullName(profile)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25, overflowWrap: "anywhere" }}>
                    {profile.emailId}
                  </Typography>
                </Box>
              </Stack>

              {!editing && !changingPassword && (
                <>
                  <Box
                    component="dl"
                    sx={{
                      m: 0,
                      bgcolor: "background.default",
                      border: "1px solid",
                      borderColor: "divider",
                      borderRadius: 2.5,
                      overflow: "hidden",
                    }}
                  >
                    <DetailRow
                      icon={<PhoneOutlined sx={{ fontSize: 17 }} />}
                      label="Phone number"
                      muted={!profile.phoneNumber}
                    >
                      {profile.phoneNumber || "Not provided"}
                    </DetailRow>
                    <Divider />
                    <DetailRow
                      icon={<BusinessOutlined sx={{ fontSize: 17 }} />}
                      label="Organisation"
                      muted={!profile.organisationName}
                    >
                      {profile.organisationName || "Not assigned"}
                    </DetailRow>
                    {profile.branchName !== undefined && (
                      <>
                        <Divider />
                        <DetailRow
                          icon={<AccountTreeOutlined sx={{ fontSize: 17 }} />}
                          label="Branch"
                          muted={!profile.branchName}
                        >
                          {profile.branchName || "Not assigned"}
                        </DetailRow>
                      </>
                    )}
                    <Divider />
                    <DetailRow
                      icon={<CalendarTodayOutlined sx={{ fontSize: 17 }} />}
                      label="Joining date"
                      muted={!profile.joiningDate}
                    >
                      {profile.joiningDate
                        ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(profile.joiningDate))
                        : "Not available"}
                    </DetailRow>
                    {profile.guardians && (
                      <>
                        <Divider />
                        <DetailRow
                          icon={<PeopleOutline sx={{ fontSize: 17 }} />}
                          label="Student guardians"
                          muted={profile.guardians.length === 0}
                        >
                          {profile.guardians.map(g => `${fullName(g)} (${g.relation})`).join(", ") || "None listed"}
                        </DetailRow>
                      </>
                    )}
                  </Box>

                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                    <Button
                      key="change-pw"
                      type="button"
                      variant="outlined"
                      startIcon={<LockResetOutlined />}
                      sx={{
                        py: 1,
                        px: 1.5,
                        borderColor: "divider",
                        color: "text.primary",
                        "&:hover": { borderColor: "text.secondary", bgcolor: "background.default" },
                      }}
                      onClick={() => {
                        setError("");
                        setSaved(false);
                        setPasswordSavedMessage("");
                        setChangingPassword(true);
                      }}
                    >
                      Change password
                    </Button>
                    <Button
                      key="edit"
                      type="button"
                      variant="contained"
                      startIcon={<EditOutlined />}
                      sx={{ py: 1, px: 1.5 }}
                      onClick={event => {
                        event.preventDefault();
                        setPhone(profile.phoneNumber ?? "");
                        setDraftImageKey(profile.profileImage ?? null);
                        setDraftImageUrl(profile.profileImageUrl ?? null);
                        setSaved(false);
                        setPasswordSavedMessage("");
                        setError("");
                        setEditing(true);
                      }}
                    >
                      Edit profile
                    </Button>
                  </Box>
                </>
              )}

              {editing && (
                <Box component="form" id="profile-phone" noValidate onSubmit={save}>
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
                    <TextField
                      autoFocus
                      fullWidth
                      type="tel"
                      autoComplete="tel"
                      label="Phone number"
                      value={phone}
                      disabled={saving}
                      error={invalid}
                      helperText={invalid ? "Enter 10 digits or + followed by 8–15 digits, starting with 1–9." : "For example, 9876543210 or +919876543210."}
                      onChange={event => { setPhone(event.target.value); setInvalid(false); }}
                    />
                  </Stack>
                </Box>
              )}

              {changingPassword && (
                <Box component="form" id="profile-password" noValidate onSubmit={savePassword}>
                  <Stack spacing={2}>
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
                </Box>
              )}
            </>
          ) : !error && (
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" sx={{ py: 4 }} role="status">
              <CircularProgress size={20} />
              <Typography variant="body2" color="text.secondary">Loading your profile…</Typography>
            </Stack>
          )}
        </Stack>
      </DialogContent>

      {profile && (
        <DialogActions
          sx={{
            px: 3,
            py: 1.5,
            borderTop: "1px solid",
            borderColor: "divider",
            bgcolor: editing || changingPassword ? "background.paper" : "background.default",
            justifyContent: editing || changingPassword ? "flex-end" : "flex-start",
          }}
        >
          {editing ? (
            <>
              <Button key="cancel-edit" type="button" variant="text" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>
                Cancel
              </Button>
              <Button key="save" type="submit" form="profile-phone" variant="contained" disabled={saving || uploadingImage}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </>
          ) : changingPassword ? (
            <>
              <Button
                key="cancel-pw"
                type="button"
                variant="text"
                disabled={saving}
                onClick={() => {
                  setChangingPassword(false);
                  setCurrentPassword("");
                  setNewPassword("");
                  setConfirmPassword("");
                  setError("");
                }}
              >
                Cancel
              </Button>
              <Button key="save-pw" type="submit" form="profile-password" variant="contained" disabled={saving}>
                {saving ? "Updating…" : "Update password"}
              </Button>
            </>
          ) : (
            <SignOutButton fullWidth variant="outlined" centered />
          )}
        </DialogActions>
      )}
    </Dialog>
  );
}
