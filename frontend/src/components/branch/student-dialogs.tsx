"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import { api, captureActiveApiContext, extractErrorMessage } from "@/lib/api";
import { useRegisterUnsavedChanges } from "@/lib/active-context";
import { formatPersonName, sessionLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type { AcademicSession, BranchClass, ClassBatch, ClassSection } from "@/types/domain";

export interface BranchStudentRecord {
  id: string;
  userId?: string;
  enrollmentNumber: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  emailId: string | null;
  phoneNumber: string | null;
  classId: string;
  className: string;
  batchId: string | null;
  batchName: string | null;
  sectionId: string | null;
  sectionCode: string | null;
}

interface BranchStudentPage {
  items: BranchStudentRecord[];
  total: number;
  page: number;
  pageSize: number;
}

const studentFields = [
  ["firstName", "First name"],
  ["lastName", "Last name"],
  ["emailId", "Email"],
  ["phoneNumber", "Phone number"],
  ["enrollmentNumber", "Enrollment number"],
  ["guardianName", "Guardian name"],
  ["guardianContact", "Guardian contact"],
] as const;

function useClassGroups(
  enabled: boolean,
  branchId: string,
  isSchool: boolean,
  activeSession: AcademicSession | null | undefined,
  classId: string,
) {
  const base = `organisations/branches/${branchId}`;
  const sectionsQuery = useApi<ClassSection[]>(
    enabled && isSchool && classId ? `${base}/class-sections?classId=${encodeURIComponent(classId)}` : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load sections for this class." },
  );
  const batchesQuery = useApi<ClassBatch[]>(
    enabled && !isSchool && activeSession && classId
      ? `${base}/${activeSession.id}/class-batches?classId=${encodeURIComponent(classId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load batches for this class." },
  );
  return {
    sections: sectionsQuery.data ?? [],
    batches: batchesQuery.data ?? [],
    loading: isSchool ? sectionsQuery.loading : batchesQuery.loading,
    error: isSchool ? sectionsQuery.error : batchesQuery.error,
  };
}

export function EnrollStudentDialog({
  open,
  branchId,
  isSchool,
  activeSession,
  classes,
  initialClassId = "",
  initialGroupId = "",
  onClose,
  onEnrolled,
}: {
  open: boolean;
  branchId: string;
  isSchool: boolean;
  activeSession: AcademicSession | null | undefined;
  classes: BranchClass[];
  initialClassId?: string;
  initialGroupId?: string;
  onClose: () => void;
  onEnrolled: (message: string) => void;
}): ReactElement {
  const [classId, setClassId] = useState(initialClassId);
  const [groupId, setGroupId] = useState(initialGroupId);
  const [addMode, setAddMode] = useState<"new" | "existing">("new");
  const [branchSearch, setBranchSearch] = useState("");
  const [selectedExistingId, setSelectedExistingId] = useState("");
  const [existingEnrollmentDate, setExistingEnrollmentDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formEdited, setFormEdited] = useState(false);
  const isDirty = open && (
    formEdited
    || classId !== initialClassId
    || groupId !== initialGroupId
    || Boolean(selectedExistingId)
  );
  useRegisterUnsavedChanges(isDirty, "student admission");

  const base = `organisations/branches/${branchId}`;
  const { sections, batches, loading: groupsLoading, error: groupsError } = useClassGroups(
    open,
    branchId,
    isSchool,
    activeSession,
    classId,
  );

  const selectedClass = classes.find((item) => item.id === classId);
  const selectedGroupLabel = isSchool
    ? (sections.find((s) => s.id === groupId)?.sectionCode ? `Section ${sections.find((s) => s.id === groupId)!.sectionCode}` : "")
    : (() => {
        const batch = batches.find((b) => b.id === groupId);
        return batch ? (batch.batchName?.trim() || batch.batchCode) : "";
      })();

  const branchStudentQuery = new URLSearchParams({
    page: "1",
    pageSize: "50",
    ...(classId ? { classId } : {}),
    ...(groupId ? { excludeBatchId: groupId } : {}),
  });
  if (branchSearch.trim()) branchStudentQuery.set("search", branchSearch.trim());

  const { data: branchStudentsData, loading: branchStudentsLoading, error: branchStudentsError } = useApi<BranchStudentPage>(
    open && !isSchool && addMode === "existing" && groupId
      ? `${base}/students?${branchStudentQuery}`
      : null,
    { fallbackError: "Could not load existing branch students." },
  );
  const branchStudents = branchStudentsData?.items ?? [];

  const isActiveSession = activeSession?.status === 1;
  const canSubmitNew = Boolean(isActiveSession && classId && groupId);

  async function submitNew(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!activeSession || !isActiveSession || !classId || !groupId || saving) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const requestContext = captureActiveApiContext();
    setSaving(true);
    setError("");
    try {
      await api("organisations/students/add", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          classId,
          branchId,
          academicSessionId: activeSession.id,
          [isSchool ? "sectionId" : "batchId"]: groupId,
        }),
      }, undefined, requestContext);
      setFormEdited(false);
      const place = [selectedClass?.className, selectedGroupLabel].filter(Boolean).join(" · ");
      onEnrolled(`${values.firstName} ${values.lastName} enrolled${place ? ` in ${place}` : ""}.`);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not enroll student."));
    } finally {
      setSaving(false);
    }
  }

  async function submitExisting(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!groupId || !selectedExistingId || saving) return;
    const chosen = branchStudents.find((student) => student.id === selectedExistingId);
    setSaving(true);
    setError("");
    try {
      await api(`${base}/batches/${groupId}/students/add-existing`, {
        method: "POST",
        body: JSON.stringify({
          studentId: selectedExistingId,
          ...(existingEnrollmentDate ? { enrollmentDate: existingEnrollmentDate } : {}),
        }),
      });
      onEnrolled(`${chosen ? formatPersonName(chosen) : "Student"} added to ${selectedGroupLabel || "batch"}.`);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not add student to batch."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} fullWidth maxWidth="sm" aria-labelledby="enroll-student-dialog-title">
      <DialogTitle id="enroll-student-dialog-title">Add Student</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          {!activeSession && (
            <Alert severity="info">
              An active academic year is required before enrolling students.
            </Alert>
          )}
          {activeSession && (
            <Typography variant="body2" color="text.secondary">
              Academic Year: <strong>{sessionLabel(activeSession)}</strong>
            </Typography>
          )}
          {(error || groupsError) && <Alert severity="error">{error || groupsError}</Alert>}

          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              select
              required
              fullWidth
              label="Class"
              value={classId}
              disabled={saving || Boolean(initialClassId && initialGroupId)}
              onChange={(event) => {
                setClassId(event.target.value);
                setGroupId("");
                setSelectedExistingId("");
                setError("");
              }}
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
                required
                fullWidth
                label="Section"
                value={groupId}
                disabled={saving || !classId || groupsLoading || Boolean(initialClassId && initialGroupId)}
                helperText={classId && !groupsLoading && !sections.length ? "No sections in this class yet." : undefined}
                onChange={(event) => {
                  setGroupId(event.target.value);
                  setError("");
                }}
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
                required
                fullWidth
                label="Batch"
                value={groupId}
                disabled={saving || !classId || groupsLoading || Boolean(initialClassId && initialGroupId)}
                helperText={classId && !groupsLoading && !batches.length ? "No batches in this class for the active year." : undefined}
                onChange={(event) => {
                  setGroupId(event.target.value);
                  setSelectedExistingId("");
                  setError("");
                }}
              >
                {batches.map((batch) => (
                  <MenuItem key={batch.id} value={batch.id}>
                    {batch.batchName?.trim() ? `${batch.batchName} (${batch.batchCode})` : batch.batchCode}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Stack>

          {!isSchool && groupId && (
            <Tabs
              value={addMode}
              onChange={(_, nextMode: "new" | "existing") => {
                setAddMode(nextMode);
                setError("");
              }}
              sx={{ borderBottom: 1, borderColor: "divider" }}
            >
              <Tab label="New student" value="new" />
              <Tab label="Existing student" value="existing" />
            </Tabs>
          )}

          {!isSchool && addMode === "existing" && groupId ? (
            <Stack component="form" id="branch-existing-student-form" spacing={2} onSubmit={submitExisting}>
              <TextField
                label="Search existing students"
                placeholder="Name, email, or enrolment number"
                value={branchSearch}
                onChange={(event) => setBranchSearch(event.target.value)}
                size="small"
              />
              {branchStudentsError ? (
                <Alert severity="error">{branchStudentsError}</Alert>
              ) : branchStudentsLoading ? (
                <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
                  <CircularProgress size={24} aria-label="Loading students" />
                </Box>
              ) : branchStudents.length ? (
                <Paper variant="outlined" sx={{ maxHeight: 240, overflowY: "auto" }}>
                  <List disablePadding aria-label="Existing students">
                    {branchStudents.map((student) => {
                      const placement = student.batchName
                        ? `Current batch: ${student.batchName}`
                        : student.sectionCode
                          ? `Current section: ${student.sectionCode}`
                          : `Class: ${student.className}`;
                      return (
                        <ListItemButton
                          key={student.id}
                          divider
                          selected={selectedExistingId === student.id}
                          onClick={() => setSelectedExistingId(student.id)}
                        >
                          <ListItemText
                            primary={`${formatPersonName(student)} (${student.enrollmentNumber})`}
                            secondary={`${student.emailId || "No email"} · ${placement}`}
                          />
                        </ListItemButton>
                      );
                    })}
                  </List>
                </Paper>
              ) : (
                <Typography color="text.secondary" sx={{ py: 1 }}>
                  No eligible existing students found for this class.
                </Typography>
              )}
              <TextField
                required
                name="enrollmentDate"
                label="Enrolment date"
                type="date"
                value={existingEnrollmentDate}
                onChange={(event) => setExistingEnrollmentDate(event.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Stack>
          ) : (
            <Stack component="form" id="branch-new-student-form" spacing={2} onSubmit={submitNew} onChange={() => setFormEdited(true)}>
              {studentFields.map(([key, label]) => (
                <TextField
                  required
                  key={key}
                  name={key}
                  label={label}
                  disabled={!canSubmitNew || saving}
                  type={key === "emailId" ? "email" : ["phoneNumber", "guardianContact"].includes(key) ? "tel" : "text"}
                />
              ))}
              <TextField
                required
                name="enrollmentDate"
                label="Enrolment date"
                type="date"
                disabled={!canSubmitNew || saving}
                defaultValue={new Date().toLocaleDateString("en-CA")}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        {!isSchool && addMode === "existing" ? (
          <Button
            variant="contained"
            form="branch-existing-student-form"
            type="submit"
            disabled={saving || !groupId || !selectedExistingId}
          >
            {saving ? "Adding..." : "Add to batch"}
          </Button>
        ) : (
          <Button
            variant="contained"
            form="branch-new-student-form"
            type="submit"
            disabled={saving || !canSubmitNew}
          >
            {saving ? "Enrolling..." : "Enroll student"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export function TransferStudentDialog({
  open,
  branchId,
  isSchool,
  activeSession,
  student,
  classes,
  onClose,
  onSaved,
}: {
  open: boolean;
  branchId: string;
  isSchool: boolean;
  activeSession: AcademicSession | null | undefined;
  student: BranchStudentRecord | null;
  classes: BranchClass[];
  onClose: () => void;
  onSaved: (message: string) => void;
}): ReactElement {
  const [classId, setClassId] = useState(student?.classId ?? "");
  const [sectionId, setSectionId] = useState(student?.sectionId ?? "");
  const [batchId, setBatchId] = useState(student?.batchId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transferDirty = Boolean(
    open && student && (
      classId !== (student.classId ?? "")
      || sectionId !== (student.sectionId ?? "")
      || batchId !== (student.batchId ?? "")
    ),
  );
  useRegisterUnsavedChanges(transferDirty, "student transfer");

  const base = `organisations/branches/${branchId}`;
  const { sections: targetSections, batches: targetBatches, loading: targetGroupsLoading, error: targetGroupsError } = useClassGroups(
    open && Boolean(student),
    branchId,
    isSchool,
    activeSession,
    classId,
  );

  const validSectionId = targetSections.some((row) => row.id === sectionId) ? sectionId : "";
  const validBatchId = targetBatches.some((row) => row.id === batchId) ? batchId : "";

  const currentPlace = student
    ? `${student.className} · ${isSchool ? (student.sectionCode ? `Section ${student.sectionCode}` : "No section") : (student.batchName || "No batch")}`
    : "";
  const destinationClass = classes.find((c) => c.id === classId)?.className;
  const destinationGroup = isSchool
    ? (targetSections.find((s) => s.id === validSectionId)?.sectionCode
      ? `Section ${targetSections.find((s) => s.id === validSectionId)!.sectionCode}`
      : null)
    : (() => {
        const b = targetBatches.find((item) => item.id === validBatchId);
        return b ? (b.batchName?.trim() || b.batchCode) : null;
      })();

  const saveTransfer = async (): Promise<void> => {
    if (!student) return;
    if (!activeSession || activeSession.status !== 1) {
      setError("An active academic year is required to transfer a student.");
      return;
    }
    if (!classId) {
      setError("Select a destination class.");
      return;
    }
    if (isSchool ? !validSectionId : !validBatchId) {
      setError(isSchool ? "Select a destination section." : "Select a destination batch.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await api(`${base}/students/${student.id}`, {
        method: "PUT",
        body: JSON.stringify({
          classId,
          academicSessionId: activeSession.id,
          ...(isSchool ? { sectionId: validSectionId } : { batchId: validBatchId }),
        }),
      });
      onSaved(`${formatPersonName(student)} moved to ${destinationClass ?? "new class"}${destinationGroup ? ` · ${destinationGroup}` : ""}.`);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not transfer student."));
    } finally {
      setSaving(false);
    }
  };

  const title = isSchool ? "Change Class / Section" : "Change Class / Batch";

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} fullWidth maxWidth="sm" aria-labelledby="transfer-student-dialog-title">
      <DialogTitle id="transfer-student-dialog-title">{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          {(error || targetGroupsError) && (
            <Alert severity="error">{error ?? targetGroupsError}</Alert>
          )}
          {!activeSession && (
            <Alert severity="info">
              No active academic year found. Moving students is only allowed in an active academic year.
            </Alert>
          )}
          {student && (
            <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: "action.hover" }}>
              <Typography fontWeight={700}>{formatPersonName(student)}</Typography>
              <Typography variant="body2" color="text.secondary">
                Enrolment: {student.enrollmentNumber}
              </Typography>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} sx={{ mt: 1 }}>
                <Typography variant="body2">
                  <strong>From:</strong> {currentPlace}
                </Typography>
                {destinationClass && destinationGroup && (
                  <>
                    <ArrowForwardOutlined fontSize="small" color="primary" sx={{ display: { xs: "none", sm: "inline-flex" } }} />
                    <Typography variant="body2" color="primary.main">
                      <strong>To:</strong> {destinationClass} · {destinationGroup}
                    </Typography>
                  </>
                )}
              </Stack>
            </Paper>
          )}

          <TextField
            select
            required
            label="Destination class"
            value={classId}
            disabled={saving}
            onChange={(event) => {
              setError(null);
              setClassId(event.target.value);
              setSectionId("");
              setBatchId("");
            }}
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
              required
              label="Destination section"
              value={validSectionId}
              disabled={saving || targetGroupsLoading || !targetSections.length}
              helperText={
                !targetGroupsLoading && !targetSections.length
                  ? "No sections available for this class."
                  : "Explicitly choose the destination section."
              }
              onChange={(event) => setSectionId(event.target.value)}
            >
              {targetSections.map((section) => (
                <MenuItem key={section.id} value={section.id}>
                  Section {section.sectionCode}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <TextField
              select
              required
              label="Destination batch"
              value={validBatchId}
              disabled={saving || targetGroupsLoading || !targetBatches.length}
              helperText={
                !targetGroupsLoading && !targetBatches.length
                  ? "No batches available in the active academic year for this class."
                  : "Explicitly choose the destination batch."
              }
              onChange={(event) => setBatchId(event.target.value)}
            >
              {targetBatches.map((batch) => (
                <MenuItem key={batch.id} value={batch.id}>
                  {batch.batchName?.trim() ? `${batch.batchName} (${batch.batchCode})` : batch.batchCode}
                </MenuItem>
              ))}
            </TextField>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => void saveTransfer()}
          disabled={
            saving ||
            !activeSession ||
            targetGroupsLoading ||
            !classId ||
            (isSchool ? !validSectionId : !validBatchId)
          }
        >
          {saving ? "Saving..." : "Confirm transfer"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
