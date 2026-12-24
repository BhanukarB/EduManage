"use client";

import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Typography, useMediaQuery, useTheme,
} from "@mui/material";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { MobileTimePicker } from "@mui/x-date-pickers/MobileTimePicker";
import dayjs from "dayjs";
import { useActiveContextQuery } from "@/lib/active-context";
import { api, extractErrorMessage, readApi } from "@/lib/api";
import { formatPersonName } from "@/lib/formatters";
import type { Role, Staff } from "@/types/domain";

export interface ClassSection {
  id: string;
  classId: string;
  sectionCode: string;
  capacity: number;
  status: number;
}

interface CreateSectionProps {
  base: string;
  classId: string;
  onClose: () => void;
  onCreated: (section: ClassSection) => void;
}

export function CreateSectionDialog({ base, classId, onClose, onCreated }: CreateSectionProps): ReactElement {
  const [code, setCode] = useState("");
  const [capacity, setCapacity] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving) return;
    if (!code.trim() || !Number.isInteger(Number(capacity)) || Number(capacity) < 1) {
      setError("Enter a section code and a positive whole-number capacity.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const section = await api<ClassSection>(`${base}/class-sections/create`, {
        method: "POST", body: JSON.stringify({ classId, sectionCode: code.trim(), capacity: Number(capacity) }),
      });
      onCreated(section);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not create section."));
    } finally {
      setSaving(false);
    }
  }

  return <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="create-section-title">
    <DialogTitle id="create-section-title">Add section</DialogTitle>
    <form onSubmit={submit}>
      <DialogContent><Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField required label="Section code" value={code} onChange={event => setCode(event.target.value)} />
        <TextField required type="number" label="Capacity" value={capacity} slotProps={{ htmlInput: { min: 1, step: 1 } }}
          onChange={event => setCapacity(event.target.value)} />
      </Stack></DialogContent>
      <DialogActions><Button disabled={saving} onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={saving} type="submit">Create section</Button></DialogActions>
    </form>
  </Dialog>;
}

interface Subject { id: string; subjectName: string; subjectCode: string }
interface SectionSubject {
  id: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  teacherUserId?: string | null;
  teacherFirstName?: string | null;
  teacherLastName?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}
interface SectionSubjectMappingResponse {
  id: string;
  subjectId: string;
  teacherUserId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}
interface TimeDraft {
  startTime: string;
  endTime: string;
}
interface Session { id: string; status: number; sessionName: string }
interface SubjectLists { branch: Subject[]; mapped: SectionSubject[] }
interface GroupSubjectsProps {
  orgId: string;
  branchId: string;
  groupType: "section" | "batch";
  groupId: string;
  groupLabel: string;
  className?: string;
}

interface SectionSubjectsProps { orgId: string; branchId: string; section: ClassSection; className?: string }
interface BatchSubjectsProps {
  orgId: string;
  branchId: string;
  batch: { id: string; batchCode: string; batchName?: string | null };
  className?: string;
}

function formatTeacherName(firstName?: string | null, lastName?: string | null): string {
  return formatPersonName({ firstName, lastName });
}

function toTimeInput(value?: string | null): string {
  return value ? value.slice(0, 5) : "";
}

function buildTimeDrafts(mapped: SectionSubject[]): Record<string, TimeDraft> {
  return Object.fromEntries(
    mapped.map(item => [
      item.id,
      { startTime: toTimeInput(item.startTime), endTime: toTimeInput(item.endTime) },
    ]),
  );
}

const GROUP_SUBJECT_CONFIG = {
  section: {
    noun: "section",
    listSegment: "sections",
    mappingSegment: "section-subjects",
    idKey: "sectionId",
  },
  batch: {
    noun: "batch",
    listSegment: "batches",
    mappingSegment: "batch-subjects",
    idKey: "batchId",
  },
} as const;

export function SectionSubjects({ orgId, branchId, section, className }: SectionSubjectsProps): ReactElement {
  return (
    <GroupSubjects
      orgId={orgId}
      branchId={branchId}
      groupType="section"
      groupId={section.id}
      groupLabel={`Section ${section.sectionCode}`}
      className={className}
    />
  );
}

export function BatchSubjects({ orgId, branchId, batch, className }: BatchSubjectsProps): ReactElement {
  return (
    <GroupSubjects
      orgId={orgId}
      branchId={branchId}
      groupType="batch"
      groupId={batch.id}
      groupLabel={batch.batchName?.trim() || batch.batchCode}
      className={className}
    />
  );
}

export function GroupSubjects({ orgId, branchId, groupType, groupId, groupLabel, className }: GroupSubjectsProps): ReactElement {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const contextQuery = useActiveContextQuery();
  const config = GROUP_SUBJECT_CONFIG[groupType];
  const base = `organisations/branches/${branchId}`;
  const [session, setSession] = useState<Session | null>(null);
  const [lists, setLists] = useState<SubjectLists | null>(null);
  const [teachers, setTeachers] = useState<Staff[]>([]);
  const [timeDrafts, setTimeDrafts] = useState<Record<string, TimeDraft>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [addError, setAddError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      try {
        const sessions = await api<Session[]>("organisations/academic-sessions");
        const current = sessions.find(item => item.status === 1);
        if (!active || !current) return;
        setSession(current);
        const [branch, mapped, roles] = await Promise.all([
          api<Subject[]>(`organisations/subjects?branchId=${branchId}`),
          api<SectionSubject[]>(`${base}/${current.id}/${config.listSegment}/${groupId}/subjects`),
          readApi<Role[]>("rbac/branch-roles", 30_000),
        ]);
        const teacherRole = roles.find(role => role.name === "teacher");
        const staffPage = teacherRole
          ? await api<{ items: Staff[] }>(
              `organisations/staff/page?branchId=${encodeURIComponent(branchId)}&roleId=${encodeURIComponent(teacherRole.id)}&page=1&pageSize=100`,
            )
          : { items: [] };
        if (active) {
          setLists({ branch, mapped });
          setTimeDrafts(buildTimeDrafts(mapped));
          setTeachers(staffPage.items.filter(member => member.status === 1));
        }
      } catch (reason) {
        if (active) setError(extractErrorMessage(reason, `Could not load ${config.noun} subjects.`));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [orgId, branchId, base, config.listSegment, config.noun, groupId]);

  const mappedIds = new Set(lists?.mapped.map(subject => subject.subjectId));
  const choices = lists?.branch.filter(subject => !mappedIds.has(subject.id)) ?? [];

  async function addSubject(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const subject = choices.find(item => item.id === selected);
    if (!session || !lists || !subject || saving) return;
    setSaving(true);
    setAddError("");
    setError("");
    setNotice("");
    try {
      const mapping = await api<SectionSubjectMappingResponse>(`${base}/${session.id}/${config.mappingSegment}/create`, {
        method: "POST", body: JSON.stringify({ [config.idKey]: groupId, subjectId: subject.id }),
      });
      const added: SectionSubject = {
        id: mapping.id,
        subjectId: subject.id,
        subjectName: subject.subjectName,
        subjectCode: subject.subjectCode,
        teacherUserId: mapping.teacherUserId ?? null,
        teacherFirstName: null,
        teacherLastName: null,
        startTime: mapping.startTime ?? null,
        endTime: mapping.endTime ?? null,
      };
      setLists({ ...lists, mapped: [...lists.mapped, added] });
      setTimeDrafts(current => ({ ...current, [added.id]: { startTime: "", endTime: "" } }));
      setSelected("");
      setAddOpen(false);
      setNotice(`${subject.subjectName} added.`);
    } catch (reason) {
      setAddError(extractErrorMessage(reason, "Could not add subject."));
      // Reconcile a competing assignment or a response lost after a successful write.
      try {
        const mapped = await api<SectionSubject[]>(`${base}/${session.id}/${config.listSegment}/${groupId}/subjects`);
        setLists({ ...lists, mapped });
        setTimeDrafts(buildTimeDrafts(mapped));
        if (mapped.some(item => item.subjectId === selected)) {
          setSelected("");
          setAddOpen(false);
        }
      } catch { /* Keep the write error visible. */ }
    } finally {
      setSaving(false);
    }
  }

  async function updateTeacher(row: SectionSubject, nextTeacherUserId: string): Promise<void> {
    if (!session || !lists || updatingId) return;
    const teacherUserId = nextTeacherUserId || null;
    setUpdatingId(row.id);
    setError("");
    setNotice("");
    try {
      await api(`${base}/${session.id}/${config.mappingSegment}/update/${row.id}`, {
        method: "PUT",
        body: JSON.stringify({ teacherUserId }),
      });
      const assigned = teacherUserId ? teachers.find(member => member.userId === teacherUserId) : undefined;
      setLists({
        ...lists,
        mapped: lists.mapped.map(item => (
          item.id === row.id
            ? {
                ...item,
                teacherUserId,
                teacherFirstName: assigned?.firstName ?? null,
                teacherLastName: assigned?.lastName ?? null,
              }
            : item
        )),
      });
      setNotice(
        assigned
          ? `${formatTeacherName(assigned.firstName, assigned.lastName)} assigned to ${row.subjectName}.`
          : `Teacher unassigned from ${row.subjectName}.`,
      );
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not update teacher."));
    } finally {
      setUpdatingId(null);
    }
  }

  function draftTimeChange(row: SectionSubject, field: "startTime" | "endTime", value: string): void {
    setTimeDrafts(current => {
      const previous = current[row.id] ?? {
        startTime: toTimeInput(row.startTime),
        endTime: toTimeInput(row.endTime),
      };
      return { ...current, [row.id]: { ...previous, [field]: value } };
    });
  }

  async function saveRowTimings(row: SectionSubject): Promise<void> {
    if (!session || !lists || updatingId) return;
    const draft = timeDrafts[row.id] ?? {
      startTime: toTimeInput(row.startTime),
      endTime: toTimeInput(row.endTime),
    };
    setError("");
    setNotice("");

    const hasStart = Boolean(draft.startTime);
    const hasEnd = Boolean(draft.endTime);
    if (hasStart !== hasEnd) {
      setError(`Set both start and end time for ${row.subjectName}, or clear both.`);
      return;
    }

    if (draft.startTime && draft.endTime && draft.startTime >= draft.endTime) {
      setError(`Start time must be earlier than end time for ${row.subjectName}.`);
      return;
    }

    const startTime = draft.startTime || null;
    const endTime = draft.endTime || null;
    setUpdatingId(row.id);
    try {
      await api(`${base}/${session.id}/${config.mappingSegment}/update/${row.id}`, {
        method: "PUT",
        body: JSON.stringify({ startTime, endTime }),
      });
      setLists({
        ...lists,
        mapped: lists.mapped.map(item => (
          item.id === row.id ? { ...item, startTime, endTime } : item
        )),
      });
      setNotice(
        startTime && endTime
          ? `Class timings saved for ${row.subjectName} (${startTime} – ${endTime}).`
          : `Class timings cleared for ${row.subjectName}.`,
      );
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not update class timings."));
      setTimeDrafts(current => ({
        ...current,
        [row.id]: { startTime: toTimeInput(row.startTime), endTime: toTimeInput(row.endTime) },
      }));
    } finally {
      setUpdatingId(null);
    }
  }

  const getRowState = (row: SectionSubject) => {
    const currentTeacherName = formatTeacherName(row.teacherFirstName, row.teacherLastName);
    const hasFallbackTeacher = Boolean(
      row.teacherUserId && !teachers.some(teacher => teacher.userId === row.teacherUserId),
    );
    const draft = timeDrafts[row.id] ?? {
      startTime: toTimeInput(row.startTime),
      endTime: toTimeInput(row.endTime),
    };
    const timingsDirty = draft.startTime !== toTimeInput(row.startTime) || draft.endTime !== toTimeInput(row.endTime);
    const incompleteRange = Boolean(draft.startTime) !== Boolean(draft.endTime);
    const invalidRange = Boolean(draft.startTime && draft.endTime && draft.startTime >= draft.endTime);
    return { currentTeacherName, hasFallbackTeacher, draft, timingsDirty, incompleteRange, invalidRange };
  };

  const renderTeacherSelect = (row: SectionSubject, hasFallbackTeacher: boolean, currentTeacherName: string, withLabel = false) => (
    <TextField
      select
      size="small"
      fullWidth
      label={withLabel ? "Teacher" : undefined}
      value={row.teacherUserId ?? ""}
      disabled={updatingId === row.id}
      slotProps={{ select: { displayEmpty: true }, htmlInput: { "aria-label": `Teacher for ${row.subjectName}` } }}
      onChange={event => void updateTeacher(row, event.target.value)}
    >
      <MenuItem value="">Unassigned</MenuItem>
      {hasFallbackTeacher && (
        <MenuItem value={row.teacherUserId ?? ""}>
          {currentTeacherName || "Assigned teacher"}
        </MenuItem>
      )}
      {teachers.map(teacher => (
        <MenuItem key={teacher.userId} value={teacher.userId}>
          {formatTeacherName(teacher.firstName, teacher.lastName)}
        </MenuItem>
      ))}
    </TextField>
  );

  const renderTimePicker = (row: SectionSubject, field: "startTime" | "endTime", value: string, invalid: boolean, label?: string) => (
    <MobileTimePicker
      label={label}
      value={value ? dayjs(`2000-01-01T${value}`) : null}
      disabled={updatingId === row.id}
      onChange={(newValue) => {
        const formatted = newValue && newValue.isValid() ? newValue.format("HH:mm") : "";
        draftTimeChange(row, field, formatted);
      }}
      slotProps={{
        textField: {
          size: "small",
          fullWidth: true,
          error: invalid,
          slotProps: { htmlInput: { "aria-label": `${field === "startTime" ? "Start" : "End"} time for ${row.subjectName}` } },
        },
      }}
    />
  );

  return <Stack spacing={2}>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    {loading && <CircularProgress size={24} aria-label="Loading subjects" />}
    {!loading && !error && !session && <Alert severity="info">An active academic year is required to manage subjects and timings.</Alert>}
    {lists && <>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Box>
          <Typography variant="subtitle1" fontWeight={700}>
            Subjects Taught in {className ? `${className} · ` : ""}{groupLabel}
          </Typography>
          {session && (
            <Typography variant="body2" color="text.secondary">
              Academic Year: {session.sessionName}
            </Typography>
          )}
        </Box>
        <Button variant="contained" disabled={!session || !choices.length}
          onClick={() => { setSelected(""); setAddError(""); setAddOpen(true); }}>
          Add subject
        </Button>
      </Box>
      {!lists.branch.length && (
        <Alert
          severity="info"
          action={
            <Button component={Link} href={`/subjects${contextQuery}`} color="inherit" size="small">
              Go to Subjects &amp; Syllabus
            </Button>
          }
        >
          No subjects are offered at this branch yet. Offer subjects at your branch first before assigning them to this {config.noun}.
        </Alert>
      )}
      <LocalizationProvider dateAdapter={AdapterDayjs}>
      {isMobile ? (
        <Stack spacing={2}>
          {lists.mapped.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
              <Typography color="text.secondary">No subjects assigned to this {config.noun} for this academic year.</Typography>
            </Paper>
          ) : lists.mapped.map(row => {
            const { currentTeacherName, hasFallbackTeacher, draft, timingsDirty, incompleteRange, invalidRange } = getRowState(row);
            const invalid = invalidRange || incompleteRange;
            return (
              <Paper key={row.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Stack spacing={1.75}>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} flexWrap="wrap">
                    <Box>
                      <Typography fontWeight={700}>{row.subjectName}</Typography>
                      <Typography variant="caption" color="text.secondary">Code: {row.subjectCode}</Typography>
                    </Box>
                    <Stack direction="row" spacing={0.75} flexWrap="wrap">
                      {!row.teacherUserId && <Chip label="No teacher" size="small" color="warning" variant="outlined" />}
                      {(!row.startTime || !row.endTime) && <Chip label="No timings" size="small" color="warning" variant="outlined" />}
                    </Stack>
                  </Stack>
                  {renderTeacherSelect(row, hasFallbackTeacher, currentTeacherName, true)}
                  <Stack direction="row" spacing={1.5}>
                    {renderTimePicker(row, "startTime", draft.startTime, invalid, "Start time")}
                    {renderTimePicker(row, "endTime", draft.endTime, invalid, "End time")}
                  </Stack>
                  {timingsDirty && (
                    <Button
                      variant="contained"
                      size="small"
                      disabled={updatingId === row.id || invalid}
                      onClick={() => void saveRowTimings(row)}
                    >
                      {updatingId === row.id ? "Saving..." : "Save timings"}
                    </Button>
                  )}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      ) : (
        <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2, overflowX: "auto" }}>
          <Table aria-label={`${config.noun === "batch" ? "Batch" : "Section"} subjects`} sx={{ minWidth: 760 }}>
            <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
              <TableRow>
                <TableCell>Subject</TableCell>
                <TableCell>Teacher</TableCell>
                <TableCell>Start time</TableCell>
                <TableCell>End time</TableCell>
                <TableCell align="right">Timings</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {lists.mapped.map(row => {
                const { currentTeacherName, hasFallbackTeacher, draft, timingsDirty, incompleteRange, invalidRange } = getRowState(row);
                const invalid = invalidRange || incompleteRange;
                return (
                  <TableRow key={row.id} sx={{ "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" } }}>
                    <TableCell>
                      <Typography fontWeight={600}>{row.subjectName}</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {row.subjectCode}
                      </Typography>
                      <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }} flexWrap="wrap">
                        {!row.teacherUserId && <Chip label="No teacher" size="small" color="warning" variant="outlined" />}
                        {(!row.startTime || !row.endTime) && <Chip label="No timings" size="small" color="warning" variant="outlined" />}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ minWidth: 210 }}>
                      {renderTeacherSelect(row, hasFallbackTeacher, currentTeacherName)}
                    </TableCell>
                    <TableCell sx={{ minWidth: 145 }}>
                      {renderTimePicker(row, "startTime", draft.startTime, invalid)}
                    </TableCell>
                    <TableCell sx={{ minWidth: 145 }}>
                      {renderTimePicker(row, "endTime", draft.endTime, invalid)}
                    </TableCell>
                    <TableCell align="right" sx={{ minWidth: 120 }}>
                      <Button
                        size="small"
                        variant={timingsDirty ? "contained" : "text"}
                        disabled={!timingsDirty || updatingId === row.id || invalid}
                        onClick={() => void saveRowTimings(row)}
                      >
                        {updatingId === row.id ? "Saving..." : timingsDirty ? "Save timings" : "Saved"}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!lists.mapped.length && (
                <TableRow>
                  <TableCell colSpan={5}>No subjects assigned for this academic year.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      </LocalizationProvider>
      {!choices.length && lists.branch.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          All subjects offered at this branch have been added to this {config.noun}.
        </Typography>
      )}
    </>}
    <Dialog open={addOpen} onClose={saving ? undefined : () => setAddOpen(false)} fullWidth maxWidth="xs" aria-labelledby="add-group-subject-title">
      <DialogTitle id="add-group-subject-title">Add subject to {config.noun}</DialogTitle>
      <form onSubmit={addSubject}>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {addError && <Alert severity="error">{addError}</Alert>}
            <TextField select fullWidth required label="Subject offered at branch" value={selected} disabled={saving}
              onChange={event => setSelected(event.target.value)}>
              {choices.map(subject => (
                <MenuItem key={subject.id} value={subject.id}>{subject.subjectName} ({subject.subjectCode})</MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={!selected || saving} type="submit">Add subject</Button>
        </DialogActions>
      </form>
    </Dialog>
  </Stack>;
}
