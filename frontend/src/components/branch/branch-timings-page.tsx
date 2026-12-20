"use client";

import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link as MuiLink,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { BatchSubjects, SectionSubjects, type ClassSection } from "./section-management";
import { readBranchIdentity, type BranchSummary } from "./branch-data";
import { useActiveContextQuery, useRegisterUnsavedChanges } from "@/lib/active-context";
import { api, extractErrorMessage } from "@/lib/api";
import { formatDateLabel, formatSchedule, sessionLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type { AcademicSession, BranchClass, ClassBatch } from "@/types/domain";

export function BranchTimingsPage({ orgId, branchId }: { orgId: string; branchId: string }): ReactElement {
  const contextQuery = useActiveContextQuery();
  const [branch, setBranch] = useState<BranchSummary["branch"] | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [editingBatch, setEditingBatch] = useState<ClassBatch | null>(null);
  const [dailyStartTime, setDailyStartTime] = useState("");
  const [dailyEndTime, setDailyEndTime] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void readBranchIdentity(orgId, branchId)
      .then((identity) => {
        if (active) setBranch(identity);
      })
      .catch((reason: unknown) => {
        if (active) setBranchError(extractErrorMessage(reason, "Could not load branch details."));
      });
    return () => { active = false; };
  }, [orgId, branchId]);

  const isSchool = branch ? branch.type === 1 : true;
  const { data: classesData, loading: classesLoading, error: classesError } = useApi<BranchClass[]>(
    `organisations/branches/${branchId}/classes`,
    { maxAgeMs: 30_000, fallbackError: "Could not load classes." },
  );
  const classes = classesData ?? [];
  const effectiveClassId = selectedClassId || classes[0]?.id || "";
  const selectedClass = classes.find((item) => item.id === effectiveClassId);

  const { data: sectionsData, loading: sectionsLoading, error: sectionsError } = useApi<ClassSection[]>(
    branch && isSchool && effectiveClassId
      ? `organisations/branches/${branchId}/class-sections?classId=${encodeURIComponent(effectiveClassId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load sections." },
  );
  const sections = sectionsData ?? [];
  const effectiveSectionId = sections.some((s) => s.id === selectedSectionId)
    ? selectedSectionId
    : (sections[0]?.id ?? "");
  const selectedSection = sections.find((s) => s.id === effectiveSectionId);

  const { data: sessions, error: sessionsError } = useApi<AcademicSession[]>(
    branch && !isSchool ? "organisations/academic-sessions" : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load academic years." },
  );
  const activeSession = sessions?.find((s) => s.status === 1) ?? null;

  const { data: batchesData, setData: setBatches, loading: batchesLoading, error: batchesError } = useApi<ClassBatch[]>(
    branch && !isSchool && activeSession && effectiveClassId
      ? `organisations/branches/${branchId}/${activeSession.id}/class-batches?classId=${encodeURIComponent(effectiveClassId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load batches." },
  );
  const batches = batchesData ?? [];
  const effectiveBatchId = batches.some((b) => b.id === selectedBatchId)
    ? selectedBatchId
    : (batches[0]?.id ?? "");
  const selectedBatch = batches.find((b) => b.id === effectiveBatchId);
  const batchTimingDirty = Boolean(
    editingBatch && (
      dailyStartTime !== (editingBatch.dailyStartTime ? editingBatch.dailyStartTime.slice(0, 5) : "")
      || dailyEndTime !== (editingBatch.dailyEndTime ? editingBatch.dailyEndTime.slice(0, 5) : "")
    ),
  );
  useRegisterUnsavedChanges(batchTimingDirty, "class timings");

  const openBatchTimingDialog = (batch: ClassBatch): void => {
    setEditingBatch(batch);
    setDailyStartTime(batch.dailyStartTime ? batch.dailyStartTime.slice(0, 5) : "");
    setDailyEndTime(batch.dailyEndTime ? batch.dailyEndTime.slice(0, 5) : "");
    setBatchError(null);
  };

  const saveBatchTimings = async (): Promise<void> => {
    if (!editingBatch || !activeSession) return;
    const hasStart = Boolean(dailyStartTime);
    const hasEnd = Boolean(dailyEndTime);
    if (hasStart !== hasEnd) {
      setBatchError("Set both daily start and end times, or clear both.");
      return;
    }
    if (dailyStartTime && dailyEndTime && dailyStartTime >= dailyEndTime) {
      setBatchError("Daily start time must be earlier than end time.");
      return;
    }
    setSavingBatch(true);
    setBatchError(null);
    try {
      const updated = await api<ClassBatch>(
        `organisations/branches/${branchId}/${activeSession.id}/class-batches/update/${editingBatch.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            batchCode: editingBatch.batchCode,
            batchName: editingBatch.batchName ?? null,
            startDate: formatDateLabel(editingBatch.startDate),
            endDate: formatDateLabel(editingBatch.endDate),
            capacity: editingBatch.capacity,
            dailyStartTime: dailyStartTime || null,
            dailyEndTime: dailyEndTime || null,
          }),
        },
      );
      setBatches((current) => (current ?? []).map((row) => (row.id === updated.id ? updated : row)));
      setEditingBatch(null);
      setNotice("Batch timings updated.");
    } catch (reason) {
      setBatchError(extractErrorMessage(reason, "Could not update batch timings."));
    } finally {
      setSavingBatch(false);
    }
  };

  const error = branchError ?? classesError ?? sectionsError ?? sessionsError ?? batchesError;

  return (
    <BranchWorkspace maxWidth={1200}>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
        <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">
          Home
        </MuiLink>
        <Typography color="text.primary">Class Timings</Typography>
      </Breadcrumbs>

      <PageHeader
        title="Class Timings"
        subtitle={
          branch
            ? isSchool
              ? "Assign teachers and set subject timings for each class and section"
              : "Assign teachers, set subject timings, and manage daily timings for coaching batches"
            : undefined
        }
      />

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {!branch || classesLoading ? (
        <PanelLoading padding={10} />
      ) : classes.length === 0 ? (
        <Alert
          severity="info"
          action={
            <Button component={Link} href={`/classes${contextQuery}`} color="inherit" size="small">
              Go to Classes
            </Button>
          }
        >
          Create a class first before setting class timings.
        </Alert>
      ) : (
        <Stack spacing={2.5}>
          <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                select
                size="small"
                label="Class"
                value={effectiveClassId}
                onChange={(event) => {
                  setSelectedClassId(event.target.value);
                  setSelectedSectionId("");
                  setSelectedBatchId("");
                }}
                sx={{ minWidth: { xs: "100%", sm: 240 } }}
              >
                {classes.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.className} ({item.classCode})
                  </MenuItem>
                ))}
              </TextField>

              {isSchool ? (
                <TextField
                  select
                  size="small"
                  label="Section"
                  value={effectiveSectionId}
                  disabled={sectionsLoading || sections.length === 0}
                  onChange={(event) => setSelectedSectionId(event.target.value)}
                  sx={{ minWidth: { xs: "100%", sm: 220 } }}
                >
                  {sections.map((section) => (
                    <MenuItem key={section.id} value={section.id}>
                      Section {section.sectionCode}
                    </MenuItem>
                  ))}
                </TextField>
              ) : (
                <TextField
                  select
                  size="small"
                  label="Batch"
                  value={effectiveBatchId}
                  disabled={batchesLoading || batches.length === 0}
                  onChange={(event) => setSelectedBatchId(event.target.value)}
                  sx={{ minWidth: { xs: "100%", sm: 220 } }}
                >
                  {batches.map((batch) => (
                    <MenuItem key={batch.id} value={batch.id}>
                      {batch.batchName?.trim() || batch.batchCode}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Stack>
          </Paper>

          {isSchool ? (
            sectionsLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
                <CircularProgress size={24} aria-label="Loading sections" />
              </Box>
            ) : !selectedSection ? (
              <Alert
                severity="info"
                action={
                  <Button component={Link} href={`/classes/${effectiveClassId}${contextQuery}`} color="inherit" size="small">
                    Add section
                  </Button>
                }
              >
                {selectedClass?.className} has no sections yet. Add a section first to assign teachers and set timings.
              </Alert>
            ) : (
              <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
                <SectionSubjects
                  key={selectedSection.id}
                  orgId={orgId}
                  branchId={branchId}
                  section={selectedSection}
                  className={selectedClass?.className}
                />
              </Paper>
            )
          ) : !activeSession && sessions ? (
            <Alert severity="info">
              No active academic year found. Batch timings can only be updated in an active academic year.
            </Alert>
          ) : batchesLoading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
              <CircularProgress size={24} aria-label="Loading batches" />
            </Box>
          ) : batches.length === 0 ? (
            <Alert
              severity="info"
              action={
                <Button component={Link} href={`/classes/${effectiveClassId}${contextQuery}`} color="inherit" size="small">
                  Add batch
                </Button>
              }
            >
              {selectedClass?.className} has no batches in the active academic year yet.
            </Alert>
          ) : selectedBatch ? (
            <Stack spacing={2.5}>
              <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1.5}>
                  <Box>
                    <Typography fontWeight={700}>{selectedBatch.batchName?.trim() || selectedBatch.batchCode}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Daily timings: {formatSchedule(selectedBatch.dailyStartTime, selectedBatch.dailyEndTime, "No timings set")}
                      {selectedBatch.batchName?.trim() ? ` · Code: ${selectedBatch.batchCode}` : ""}
                      {activeSession ? ` · ${sessionLabel(activeSession)}` : ""}
                    </Typography>
                  </Box>
                  <Button variant="outlined" size="small" onClick={() => openBatchTimingDialog(selectedBatch)}>
                    Set daily timings
                  </Button>
                </Stack>
              </Paper>
              <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
                <BatchSubjects
                  key={selectedBatch.id}
                  orgId={orgId}
                  branchId={branchId}
                  batch={selectedBatch}
                  className={selectedClass?.className}
                />
              </Paper>
            </Stack>
          ) : null}
        </Stack>
      )}

      <Dialog open={Boolean(editingBatch)} onClose={() => !savingBatch && setEditingBatch(null)} maxWidth="xs" fullWidth aria-labelledby="batch-timings-title">
        <DialogTitle id="batch-timings-title">
          Set timings{editingBatch ? ` · ${editingBatch.batchName?.trim() || editingBatch.batchCode}` : ""}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {batchError && <Alert severity="error">{batchError}</Alert>}
            <TextField
              fullWidth
              type="time"
              label="Daily start time"
              slotProps={{ inputLabel: { shrink: true } }}
              value={dailyStartTime}
              onChange={(event) => setDailyStartTime(event.target.value)}
            />
            <TextField
              fullWidth
              type="time"
              label="Daily end time"
              slotProps={{ inputLabel: { shrink: true } }}
              value={dailyEndTime}
              onChange={(event) => setDailyEndTime(event.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingBatch(null)} disabled={savingBatch}>Cancel</Button>
          <Button variant="contained" onClick={() => void saveBatchTimings()} disabled={savingBatch}>
            {savingBatch ? "Saving..." : "Save timings"}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
    </BranchWorkspace>
  );
}
