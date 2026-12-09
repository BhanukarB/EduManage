"use client";

import { useState, type ReactElement } from "react";
import { useSearchParams } from "next/navigation";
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
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import EditOutlined from "@mui/icons-material/EditOutlined";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { StatusChip } from "@/components/common/status-chip";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import type { AcademicSession } from "@/types/domain";

interface SessionFormState {
  sessionName: string;
  startDate: string;
  endDate: string;
  status: number;
}

function toDateInput(value?: string): string {
  if (!value) return "";
  return value.length >= 10 ? value.slice(0, 10) : value;
}

function formatYearTitle(session: AcademicSession): string {
  return session.sessionName?.trim() || `${toDateInput(session.startDate)} – ${toDateInput(session.endDate)}`;
}

interface PendingStatusChange {
  type: "activate" | "deactivate_only";
  targetSession?: AcademicSession;
  fromSave?: boolean;
}

export function AcademicSessionsPage({}: { orgId: string }): ReactElement {
  const searchParams = useSearchParams();
  const { data: sessions, setData: setSessions, error: loadError } = useApi<AcademicSession[]>(
    "organisations/academic-sessions",
    { fallbackError: "Could not load academic years." },
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [actionDismissed, setActionDismissed] = useState(false);
  const [editing, setEditing] = useState<AcademicSession | null>(null);
  const [form, setForm] = useState<SessionFormState>({
    sessionName: "",
    startDate: "",
    endDate: "",
    status: 1,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [pendingChange, setPendingChange] = useState<PendingStatusChange | null>(null);

  const activeSession = sessions?.find((s) => s.status === 1) ?? null;
  const otherSessions = sessions?.filter((s) => s.status !== 1) ?? [];

  const openCreate = (): void => {
    setEditing(null);
    setForm({
      sessionName: "",
      startDate: "",
      endDate: "",
      status: activeSession ? 0 : 1,
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const autoOpenCreate = Boolean(!actionDismissed && sessions && searchParams.get("action") === "add");
  const effectiveDialogOpen = dialogOpen || autoOpenCreate;
  const effectiveForm: SessionFormState = dialogOpen
    ? form
    : {
        sessionName: "",
        startDate: "",
        endDate: "",
        status: activeSession ? 0 : 1,
      };

  const openEdit = (session: AcademicSession): void => {
    setEditing(session);
    setForm({
      sessionName: session.sessionName ?? "",
      startDate: toDateInput(session.startDate),
      endDate: toDateInput(session.endDate),
      status: session.status,
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const applySavedSession = (saved: AcademicSession, isEdit: boolean): void => {
    setSessions((current) => {
      const list = current ?? [];
      const updatedList =
        saved.status === 1
          ? list.map((item) => (item.id === saved.id ? saved : { ...item, status: 0 }))
          : list.map((item) => (item.id === saved.id ? saved : item));
      return isEdit ? updatedList : [saved, ...updatedList];
    });
  };

  const executeSaveSession = async (overrideStatus?: number): Promise<void> => {
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        sessionName: effectiveForm.sessionName.trim() || null,
        startDate: effectiveForm.startDate,
        endDate: effectiveForm.endDate,
        status: overrideStatus ?? effectiveForm.status,
      };
      const saved = editing
        ? await api<AcademicSession>(`organisations/academic-sessions/update/${editing.id}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          })
        : await api<AcademicSession>("organisations/academic-sessions/create", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      applySavedSession(saved, Boolean(editing));
      setDialogOpen(false);
      setActionDismissed(true);
      setPendingChange(null);
      setNotice(editing ? "Academic year updated." : "Academic year created.");
    } catch (reason: unknown) {
      setFormError(extractErrorMessage(reason, "Could not save academic year."));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = (): void => {
    if (!effectiveForm.startDate || !effectiveForm.endDate) {
      setFormError("Start date and end date are required.");
      return;
    }
    if (effectiveForm.endDate < effectiveForm.startDate) {
      setFormError("End date must be on or after start date.");
      return;
    }

    // Warn if switching active year when another year is already active
    if (effectiveForm.status === 1 && activeSession && (!editing || editing.id !== activeSession.id)) {
      setPendingChange({ type: "activate", fromSave: true });
      return;
    }

    // Warn if deactivating the only active academic year
    if (editing && editing.status === 1 && effectiveForm.status === 0) {
      setPendingChange({ type: "deactivate_only", targetSession: editing, fromSave: true });
      return;
    }

    void executeSaveSession();
  };

  const executeMakeActive = async (session: AcademicSession): Promise<void> => {
    setSaving(true);
    try {
      const saved = await api<AcademicSession>(`organisations/academic-sessions/update/${session.id}`, {
        method: "PUT",
        body: JSON.stringify({
          sessionName: session.sessionName?.trim() || null,
          startDate: toDateInput(session.startDate),
          endDate: toDateInput(session.endDate),
          status: 1,
        }),
      });
      applySavedSession(saved, true);
      setPendingChange(null);
      setNotice(`${formatYearTitle(saved)} is now the active academic year.`);
    } catch (reason: unknown) {
      setPendingChange(null);
      setNotice(extractErrorMessage(reason, "Could not activate academic year."));
    } finally {
      setSaving(false);
    }
  };

  const loading = !sessions && !loadError;

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1360, mx: "auto", p: { xs: 2, md: 5 } }}>
      <PageHeader
        title="Academic Years"
        subtitle="The active academic year is used for student enrolment, transfers, classes, and attendance."
        action={
          <Button variant="contained" disabled={loading} startIcon={<AddOutlined />} onClick={openCreate}>
            Add Academic Year
          </Button>
        }
      />

      {loadError && <Alert severity="error" sx={{ mb: 2 }}>{loadError}</Alert>}

      {loading ? (
        <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
          <PanelLoading padding={8} />
        </Paper>
      ) : sessions?.length ? (
        <Stack spacing={3}>
          {activeSession ? (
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
                direction={{ xs: "column", sm: "row" }}
                justifyContent="space-between"
                alignItems={{ xs: "flex-start", sm: "center" }}
                spacing={2}
              >
                <Box>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                    <Chip
                      size="small"
                      icon={<CheckCircleOutline />}
                      label="Currently Active"
                      color="success"
                    />
                  </Stack>
                  <Typography variant="h5" fontWeight={700}>
                    {formatYearTitle(activeSession)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                    {toDateInput(activeSession.startDate)} to {toDateInput(activeSession.endDate)}
                  </Typography>
                </Box>
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<EditOutlined />}
                  onClick={() => openEdit(activeSession)}
                >
                  Edit Details
                </Button>
              </Stack>
            </Paper>
          ) : (
            <Alert severity="warning">
              No academic year is currently active. Student enrolment and transfers require an active academic year.
            </Alert>
          )}

          <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
            <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
              {activeSession ? "Other academic years" : "Academic years"}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Past or upcoming academic years. Switching the active year keeps all historical records intact.
            </Typography>

            {otherSessions.length > 0 ? (
              <TableContainer sx={{ border: "1px solid", borderColor: "grey.300", borderRadius: 2, overflowX: "auto" }}>
                <Table className="mobile-records" aria-label="Other academic years" sx={{ minWidth: 620 }}>
                  <TableHead
                    sx={{
                      bgcolor: "action.hover",
                      "& th": { fontWeight: 700, borderBottom: "1px solid", borderColor: "grey.300" },
                    }}
                  >
                    <TableRow>
                      <TableCell scope="col">Academic year</TableCell>
                      <TableCell scope="col">Start date</TableCell>
                      <TableCell scope="col">End date</TableCell>
                      <TableCell scope="col">Status</TableCell>
                      <TableCell scope="col" align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {otherSessions.map((session) => (
                      <TableRow
                        key={session.id}
                        sx={{
                          "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" },
                          "&:last-child > td": { borderBottom: 0 },
                        }}
                      >
                        <TableCell sx={{ fontWeight: 600 }}>{formatYearTitle(session)}</TableCell>
                        <TableCell data-label="Start date">{toDateInput(session.startDate)}</TableCell>
                        <TableCell data-label="End date">{toDateInput(session.endDate)}</TableCell>
                        <TableCell data-label="Status"><StatusChip status={session.status} /></TableCell>
                        <TableCell data-label="Actions" align="right">
                          <Stack direction="row" spacing={1} justifyContent="flex-end">
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => {
                                if (activeSession) {
                                  setPendingChange({ type: "activate", targetSession: session });
                                } else {
                                  void executeMakeActive(session);
                                }
                              }}
                            >
                              Make Active
                            </Button>
                            <Button size="small" onClick={() => openEdit(session)}>
                              Edit Details
                            </Button>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : (
              <Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>
                No other academic years added yet.
              </Typography>
            )}
          </Paper>
        </Stack>
      ) : (
        <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 3, md: 4 }, textAlign: "center" }}>
          <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
            No academic years yet
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Create your first academic year (such as 2026–27) so branches can enrol students and run classes.
          </Typography>
          <Button variant="contained" startIcon={<AddOutlined />} onClick={openCreate}>
            Add Academic Year
          </Button>
        </Paper>
      )}

      {/* Create / Edit Academic Year Dialog */}
      <Dialog open={effectiveDialogOpen} onClose={() => { if (!saving) { setDialogOpen(false); setActionDismissed(true); } }} fullWidth maxWidth="sm">
        <DialogTitle component="div" sx={{ pb: 1 }}>
          <Typography variant="h6" component="h2" fontWeight={700}>
            {editing ? "Edit academic year" : "Add academic year"}
          </Typography>
          <DialogContentText sx={{ mt: 0.5 }}>
            {editing
              ? "Update the academic year dates, name, or active status."
              : "Create an academic year for your institute."}
          </DialogContentText>
        </DialogTitle>
        <DialogContent dividers sx={{ pt: 3, pb: 3 }}>
          <Stack spacing={2.5}>
            {formError && <Alert severity="error">{formError}</Alert>}
            <TextField
              label="Academic year name"
              placeholder="e.g. 2026-27"
              value={effectiveForm.sessionName}
              onChange={(event) => {
                setDialogOpen(true);
                setForm({ ...effectiveForm, sessionName: event.target.value });
              }}
              fullWidth
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                required
                fullWidth
                type="date"
                label="Start date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={effectiveForm.startDate}
                onChange={(event) => {
                  setDialogOpen(true);
                  setForm({ ...effectiveForm, startDate: event.target.value });
                }}
              />
              <TextField
                required
                fullWidth
                type="date"
                label="End date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={effectiveForm.endDate}
                onChange={(event) => {
                  setDialogOpen(true);
                  setForm({ ...effectiveForm, endDate: event.target.value });
                }}
              />
            </Stack>
            <TextField
              select
              label="Status"
              value={effectiveForm.status}
              onChange={(event) => {
                setDialogOpen(true);
                setForm({ ...effectiveForm, status: Number(event.target.value) });
              }}
              helperText="Only one academic year can be active at a time. The active year is used for student enrolment and transfers."
              fullWidth
            >
              <MenuItem value={1}>Active</MenuItem>
              <MenuItem value={0}>Inactive</MenuItem>
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setDialogOpen(false); setActionDismissed(true); }} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSaveClick}
            disabled={saving || !effectiveForm.startDate || !effectiveForm.endDate}
          >
            {saving ? "Saving…" : editing ? "Save changes" : "Add Academic Year"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Confirm Active Academic Year Switch or Deactivation */}
      <Dialog
        open={Boolean(pendingChange)}
        onClose={() => !saving && setPendingChange(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="confirm-academic-year-title"
      >
        <DialogTitle id="confirm-academic-year-title">
          {pendingChange?.type === "deactivate_only"
            ? "Deactivate the only active academic year?"
            : "Switch active academic year?"}
        </DialogTitle>
        <DialogContent>
          {pendingChange?.type === "deactivate_only" ? (
            <DialogContentText>
              If no academic year is active, branches will not be able to enrol new students, process transfers, or start workflows that depend on an active academic year.
            </DialogContentText>
          ) : (
            <Stack spacing={1.5}>
              <DialogContentText>
                New student enrolments, transfers, and active-year workflows will use the new active year. Historical records from the previous year remain preserved.
              </DialogContentText>
              {activeSession && (
                <Paper variant="outlined" sx={{ p: 1.5, borderRadius: "8px" }}>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Current active year
                  </Typography>
                  <Typography variant="subtitle2" fontWeight={700}>
                    {formatYearTitle(activeSession)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                    New active year
                  </Typography>
                  <Typography variant="subtitle2" fontWeight={700} color="primary.main">
                    {pendingChange?.targetSession
                      ? formatYearTitle(pendingChange.targetSession)
                      : form.sessionName.trim() || `${form.startDate} – ${form.endDate}`}
                  </Typography>
                </Paper>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingChange(null)} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            color={pendingChange?.type === "deactivate_only" ? "warning" : "primary"}
            disabled={saving}
            onClick={() => {
              if (!pendingChange) return;
              if (pendingChange.fromSave) {
                void executeSaveSession();
              } else if (pendingChange.targetSession) {
                void executeMakeActive(pendingChange.targetSession);
              }
            }}
          >
            {saving
              ? "Updating…"
              : pendingChange?.type === "deactivate_only"
                ? "Deactivate anyway"
                : "Make Active"}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
    </Box>
  );
}
