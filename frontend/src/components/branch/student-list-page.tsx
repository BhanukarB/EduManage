"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Alert, Box, Breadcrumbs, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Link as MuiLink, List, ListItemButton, ListItemText, MenuItem, Paper, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Tabs, TextField, Typography } from "@mui/material";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import CancelOutlined from "@mui/icons-material/CancelOutlined";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import FamilyRestroomOutlined from "@mui/icons-material/FamilyRestroomOutlined";
import { api, extractErrorMessage, readApi } from "@/lib/api";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import dynamic from "next/dynamic";
const AttendanceCalendar = dynamic(() => import("@/components/teacher/attendance-calendar").then((mod) => mod.AttendanceCalendar));
import { TeacherSyllabusTab } from "@/components/teacher/teacher-syllabus-tab";
import { TeacherMaterialsTab, type QuestionMaterialSubtab } from "@/components/teacher/teacher-materials-tab";
import { TeacherAssessmentsTab } from "@/components/teacher/teacher-assessments-tab";
import { SectionHeader } from "@/components/pages/section-details-page";
import { PageHeader } from "@/components/common/page-header";
import { formatPersonName } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type { AcademicSession } from "@/types/domain";

import { useActiveContextQuery } from "@/lib/active-context";

interface Contact {
  firstName: string;
  middleName: string | null;
  lastName: string;
  phoneNumber: string | null;
}
interface Student extends Contact {
  present: boolean | null;
  id: string;
  enrollmentNumber: string;
  emailId: string | null;
  guardians: Contact[];
}
interface ListPage {
  presentCount: number;
  subjects: { subjectId: string; subjectName: string }[];
  subjectId: string | null;
  date: string;
  group: { name: string; classId: string; className: string; academicSessionId?: string };
  items: Student[];
  page: number;
  pageSize: number;
  total: number;
}
interface BranchStudent extends Contact {
  id: string;
  userId: string;
  enrollmentNumber: string;
  emailId: string | null;
  classId: string;
  className: string;
  batchId: string | null;
  batchName: string | null;
  sectionId: string | null;
  sectionCode: string | null;
}
interface BranchStudentPage {
  items: BranchStudent[];
  total: number;
  page: number;
  pageSize: number;
}
interface StudentListProps {
  orgId: string;
  branchId: string;
  classId: string;
  groupId: string;
  groupType: "sections" | "batches";
  readOnly?: boolean;
}
const fields = [
  ["firstName", "First name"], ["lastName", "Last name"], ["emailId", "Email"],
  ["phoneNumber", "Phone number"], ["enrollmentNumber", "Enrollment number"],
  ["guardianName", "Guardian name"], ["guardianContact", "Guardian contact"],
] as const;

export function StudentListPage({ orgId, branchId, classId, groupId, groupType, readOnly = false }: StudentListProps): ReactElement {
  const contextQuery = useActiveContextQuery();
  const search = useSearchParams();
  const page = readOnly ? "1" : search.get("page") ?? "1";
  const pageSize = search.get("pageSize") ?? "10";
  const params = new URLSearchParams({ page, pageSize });
  const subjectId = search.get("subjectId");
  const date = search.get("date") || new Date().toLocaleDateString("en-CA");
  if (readOnly) {
    params.set("date", date);
    if (subjectId) params.set("subjectId", subjectId);
  }
  const rosterPath = `organisations/branches/${branchId}/${groupType}/${groupId}/students`;
  const path = `${rosterPath}?${params}`;
  const [attendanceError, setAttendanceError] = useState("");
  const [attendanceSuccess, setAttendanceSuccess] = useState("");
  const [markingStudentId, setMarkingStudentId] = useState<string | null>(null);
  const [result, setResult] = useState<{ path: string; data?: ListPage; error?: string } | null>(null);
  const current = result?.path === path ? result : null;
  const list = current?.data;
  const group = list?.group;
  const [studentTab, setStudentTab] = useState<"attendance" | "details">("attendance");
  type TeacherTab = "attendance" | "study-material" | "question-material" | "assessments" | "syllabus" | "students";
  const tabParam = search.get("tab");
  const initialTeacherTab: TeacherTab =
    tabParam === "study-material" ||
    tabParam === "question-material" ||
    tabParam === "assessments" ||
    tabParam === "syllabus" ||
    tabParam === "students" ||
    tabParam === "attendance"
      ? tabParam
      : "attendance";
  const [teacherTab, setTeacherTab] = useState<TeacherTab>(initialTeacherTab);
  const [questionSubtab, setQuestionSubtab] = useState<QuestionMaterialSubtab>(
    search.get("action") === "generate" ? "ai-bank" : "uploaded",
  );
  const [selectedAiDocumentId, setSelectedAiDocumentId] = useState<string | null>(null);
  const [activeAiJobId, setActiveAiJobId] = useState<string | null>(null);
  const [activeAiJobDocumentId, setActiveAiJobDocumentId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Student | null>(null);
  const [adding, setAdding] = useState(false);
  const [addMode, setAddMode] = useState<"new" | "existing">("new");
  const [branchSearch, setBranchSearch] = useState("");
  const [selectedExistingId, setSelectedExistingId] = useState<string>("");
  const [existingEnrollmentDate, setExistingEnrollmentDate] = useState<string>(() => new Date().toLocaleDateString("en-CA"));
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const { data: sessions } = useApi<AcademicSession[]>(
    !readOnly ? "organisations/academic-sessions" : null,
    { maxAgeMs: 30_000 },
  );
  const groupSession = groupType === "sections"
    ? sessions?.find((session) => session.status === 1)
    : sessions?.find((session) => session.id === group?.academicSessionId);
  const isActiveSession = groupSession?.status === 1;
  useEffect(() => {
    let active = true;
    readApi<ListPage>(path).then(data => {
      if (!active) return;
      setResult(data.group.classId === classId ? { path, data } : { path, error: "This group belongs to another class." });
    })
      .catch(reason => { if (active) setResult({ path, error: extractErrorMessage(reason, "Could not load students.") }); });
    return () => { active = false; };
  }, [classId, path, revision]);

  const sentinel = useRef<HTMLDivElement>(null);
  const [moreError, setMoreError] = useState<{ path: string; message: string } | null>(null);
  const nextPage = readOnly && list && list.page * list.pageSize < list.total ? list.page + 1 : null;
  const loadError = moreError?.path === path ? moreError.message : null;
  useEffect(() => {
    if (!sentinel.current || !nextPage || markingStudentId || loadError) return;
    let active = true;
    let requested = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || requested) return;
      requested = true;
      const next = new URL(path, window.location.origin);
      next.searchParams.set("page", String(nextPage));
      readApi<ListPage>(next.pathname.slice(1) + next.search).then(data => {
        if (!active) return;
        setResult(previous => {
          if (previous?.path !== path || !previous.data) return previous;
          const items = new Map(previous.data.items.map(student => [student.id, student]));
          for (const student of data.items) items.set(student.id, student);
          return { path, data: { ...data, items: Array.from(items.values()) } };
        });
      }).catch(reason => {
        if (active) setMoreError({ path, message: extractErrorMessage(reason, "Could not load more students.") });
      });
    }, { rootMargin: "160px" });
    observer.observe(sentinel.current);
    return () => { active = false; observer.disconnect(); };
  }, [nextPage, path, markingStudentId, loadError]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!group || !groupSession || !isActiveSession) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError("");
    try {
      await api("organisations/students/add", { method: "POST", body: JSON.stringify({
        ...values, classId, branchId, academicSessionId: groupSession.id,
        [groupType === "sections" ? "sectionId" : "batchId"]: groupId,
      }) });
      setAdding(false);
      setConfirmation(`${values.firstName} ${values.lastName} enrolled in ${group.name}.`);
      setResult(null);
      setRevision(value => value + 1);
      reloadBranchStudents();
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not enroll student."));
    } finally {
      setSaving(false);
    }
  }

  const branchStudentQuery = new URLSearchParams({ page: "1", pageSize: "50", classId, excludeBatchId: groupId });
  if (branchSearch.trim()) branchStudentQuery.set("search", branchSearch.trim());
  const {
    data: branchStudentsData,
    loading: branchStudentsLoading,
    error: branchStudentsError,
    reload: reloadBranchStudents,
  } = useApi<BranchStudentPage>(
    adding && groupType === "batches" && addMode === "existing"
      ? `organisations/branches/${branchId}/students?${branchStudentQuery}`
      : null,
    { fallbackError: "Could not load branch students." },
  );
  const branchStudents = branchStudentsData?.items ?? [];

  async function submitExisting(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!group || !selectedExistingId) return;
    const chosen = branchStudents.find((student) => student.id === selectedExistingId);
    setSaving(true);
    setError("");
    try {
      await api(`organisations/branches/${branchId}/batches/${groupId}/students/add-existing`, {
        method: "POST",
        body: JSON.stringify({
          studentId: selectedExistingId,
          ...(existingEnrollmentDate ? { enrollmentDate: existingEnrollmentDate } : {}),
        }),
      });
      setAdding(false);
      setSelectedExistingId("");
      setBranchSearch("");
      setConfirmation(`${chosen ? formatPersonName(chosen) : "Student"} added to ${group.name}.`);
      setResult(null);
      setRevision((value) => value + 1);
    } catch (reason) {
      setError(extractErrorMessage(reason, "Could not add student to batch."));
    } finally {
      setSaving(false);
    }
  }

  function close(): void {
    if (saving) return;
    setAdding(false);
    setAddMode("new");
    setSelectedExistingId("");
    setBranchSearch("");
    setSelected(null);
    setStudentTab("attendance");
    setError("");
  }

  function changeAttendanceFilter(key: "subjectId" | "date", value: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set(key, value);
    setAttendanceError("");
    setAttendanceSuccess("");
    window.history.replaceState(null, "", url);
  }

  async function markAttendance(student: Student, present: boolean): Promise<void> {
    if (!list?.subjectId || markingStudentId) return;
    if (student.present === present) return;
    setMarkingStudentId(student.id);
    setAttendanceError("");
    setAttendanceSuccess("");
    try {
      await api(`${rosterPath}/${student.id}/attendance`, {
        method: "PUT",
        body: JSON.stringify({ subjectId: list.subjectId, date: list.date, present }),
      });
      setResult((previous) => {
        if (previous?.path !== path || !previous.data) return previous;
        const wasPresent = student.present === true;
        const delta = present && !wasPresent ? 1 : !present && wasPresent ? -1 : 0;
        return {
          path,
          data: {
            ...previous.data,
            presentCount: Math.max(0, previous.data.presentCount + delta),
            items: previous.data.items.map((item) =>
              item.id === student.id ? { ...item, present } : item,
            ),
          },
        };
      });
      setAttendanceSuccess(
        `${formatPersonName(student)} marked ${present ? "Present" : "Absent"}.`,
      );
    } catch (reason) {
      setAttendanceError(extractErrorMessage(reason, "Could not save attendance."));
    } finally {
      setMarkingStudentId(null);
    }
  }

  function paginate(nextPage: number, nextSize: number): void {
    const url = new URL(window.location.href);
    url.searchParams.set("page", String(nextPage));
    url.searchParams.set("pageSize", String(nextSize));
    window.history.pushState(null, "", url);
  }

  const addStudentAction = !readOnly && group ? <Button variant="contained" disabled={!isActiveSession}
    onClick={() => { setConfirmation(""); setAdding(true); }}>Add student</Button> : undefined;
  const activeSubject = list?.subjects.find((item) => item.subjectId === (list.subjectId ?? subjectId));

  return <BranchWorkspace>
    {!readOnly && (groupType === "sections" || groupType === "batches") ? (
      <SectionHeader classId={classId} sectionId={groupId} groupType={groupType} name={group?.name} tab="students" action={addStudentAction} />
    ) : readOnly ? <>
    <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
      <MuiLink component={Link} href={`/dashboard${contextQuery}`}>Home</MuiLink>
      <MuiLink component={Link} href={`/classes${contextQuery}`}>My Classes</MuiLink>
      <Typography color="text.primary">
        {group ? `${group.className} · ${group.name}` : "Class details"}
      </Typography>
    </Breadcrumbs>
    <Paper
      variant="outlined"
      sx={{
        p: { xs: 2, md: 2.5 },
        mb: 2.5,
        borderRadius: "12px",
        borderLeft: "4px solid",
        borderLeftColor: "primary.main",
        bgcolor: "action.hover",
      }}
    >
      <Typography variant="h4" component="h1" fontWeight={700}>
        {group ? `${group.className} · ${group.name}` : "Class"}
      </Typography>
      {activeSubject && (
        <Typography variant="subtitle1" color="text.secondary" sx={{ mt: 0.5 }}>
          Subject: {activeSubject.subjectName}
        </Typography>
      )}
    </Paper>
    </> : <>
    <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 3 }}>
      <MuiLink component={Link} href={`/classes${contextQuery}`}>Classes</MuiLink>
      <MuiLink component={Link} href={`/classes/${classId}${contextQuery}`}>{group?.className ?? "Class details"}</MuiLink>
      <Typography color="text.primary">Students</Typography>
    </Breadcrumbs>
    <PageHeader title="Student list" subtitle={group && `${group.className} · ${group.name}`}
      action={addStudentAction} />
    </>}
    {readOnly && (
      <Tabs
        value={teacherTab}
        onChange={(_, nextTab: TeacherTab) => setTeacherTab(nextTab)}
        variant="scrollable"
        scrollButtons="auto"
        aria-label="Class sections"
        sx={{ borderBottom: 1, borderColor: "divider", mb: 2.5 }}
      >
        <Tab label="Attendance" value="attendance" />
        <Tab label="Study Notes" value="study-material" />
        <Tab label="Questions" value="question-material" />
        <Tab label="Tests" value="assessments" />
        <Tab label="Syllabus" value="syllabus" />
        <Tab label="Students" value="students" />
      </Tabs>
    )}
    {readOnly && teacherTab === "syllabus" ? (
      <TeacherSyllabusTab
        orgId={orgId}
        branchId={branchId}
        classId={classId}
        groupType={groupType}
        groupId={groupId}
        subjectId={list?.subjectId ?? subjectId}
        subjects={list?.subjects}
        onSubjectChange={(nextSubjectId) => changeAttendanceFilter("subjectId", nextSubjectId)}
      />
    ) : readOnly && teacherTab === "assessments" ? (
      <TeacherAssessmentsTab
        branchId={branchId}
        classId={classId}
        groupType={groupType}
        groupId={groupId}
        academicSessionId={groupSession?.id}
        subjectId={list?.subjectId ?? subjectId ?? undefined}
        subjects={list?.subjects}
        onSubjectChange={(nextSubjectId) => changeAttendanceFilter("subjectId", nextSubjectId)}
        initialAction={search.get("action") === "create" ? "create" : null}
      />
    ) : readOnly && (teacherTab === "study-material" || teacherTab === "question-material") ? (
      <TeacherMaterialsTab
        branchId={branchId}
        classId={classId}
        className={group?.className}
        groupType={groupType}
        groupId={groupId}
        academicSessionId={groupSession?.id}
        materialType={teacherTab === "question-material" ? 1 : 2}
        subjectId={list?.subjectId ?? subjectId}
        subjects={list?.subjects}
        onSubjectChange={(nextSubjectId) => changeAttendanceFilter("subjectId", nextSubjectId)}
        questionSubtab={questionSubtab}
        onQuestionSubtabChange={setQuestionSubtab}
        selectedAiDocumentId={selectedAiDocumentId}
        onViewAiQuestions={(docId) => {
          setSelectedAiDocumentId(docId);
          setQuestionSubtab("ai-bank");
          setTeacherTab("question-material");
        }}
        activeAiJobId={activeAiJobId}
        activeAiJobDocumentId={activeAiJobDocumentId}
        onAiJobStarted={(jobId, docId) => {
          setActiveAiJobId(jobId);
          setActiveAiJobDocumentId(docId);
        }}
        onAiJobCleared={() => {
          setActiveAiJobId(null);
          setActiveAiJobDocumentId(null);
        }}
        initialAction={
          search.get("action") === "upload"
            ? "upload"
            : search.get("action") === "generate"
              ? "generate"
              : null
        }
      />
    ) : <>
    {!readOnly && group && sessions && !isActiveSession && (
      <Alert severity="info" sx={{ mb: 2 }}>
        Student enrollment requires an active academic session.
      </Alert>
    )}
    {readOnly && teacherTab === "attendance" && (
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }}>
        {list?.subjectId && list.subjects.length > 1 && (
          <TextField
            select
            label="Subject"
            size="small"
            value={list.subjectId}
            disabled={Boolean(markingStudentId)}
            onChange={(event) => changeAttendanceFilter("subjectId", event.target.value)}
            sx={{ minWidth: { sm: 220 } }}
          >
            {list.subjects.map((subject) => (
              <MenuItem key={subject.subjectId} value={subject.subjectId}>
                {subject.subjectName}
              </MenuItem>
            ))}
          </TextField>
        )}
        <TextField
          type="date"
          size="small"
          label="Attendance date"
          value={date}
          disabled={Boolean(markingStudentId)}
          slotProps={{ inputLabel: { shrink: true } }}
          onChange={(event) => changeAttendanceFilter("date", event.target.value)}
        />
      </Stack>
    )}
    {attendanceError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setAttendanceError("")}>{attendanceError}</Alert>}
    {attendanceSuccess && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setAttendanceSuccess("")}>{attendanceSuccess}</Alert>}
    {confirmation && <Alert severity="success" sx={{ mb: 2 }}>{confirmation}</Alert>}
    {current?.error ? (
      <Alert severity="error">{current.error}</Alert>
    ) : !list ? (
      <CircularProgress aria-label="Loading students" />
    ) : readOnly && teacherTab === "attendance" ? (
      <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          flexWrap="wrap"
          gap={1}
          sx={{ px: { xs: 2, sm: 2.5 }, py: 1.5, borderBottom: "1px solid", borderColor: "divider", bgcolor: "action.hover" }}
        >
          <Typography role="status" variant="subtitle1" fontWeight={700}>
            Present: {list.presentCount} of {list.total} students
          </Typography>
          {markingStudentId && (
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={16} />
              <Typography variant="caption" color="text.secondary">Saving...</Typography>
            </Stack>
          )}
        </Stack>
        {!list.items.length ? (
          <Typography color="text.secondary" sx={{ p: 4, textAlign: "center" }}>
            No students enrolled.
          </Typography>
        ) : (
          <List disablePadding aria-label="Attendance list">
            {list.items.map((student) => {
              const isPresent = student.present === true;
              const isAbsent = student.present === false;
              const isSavingThis = markingStudentId === student.id;
              return (
                <Box
                  key={student.id}
                  sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.5,
                    borderBottom: "1px solid",
                    borderColor: "divider",
                    display: "flex",
                    flexDirection: { xs: "column", sm: "row" },
                    alignItems: { xs: "stretch", sm: "center" },
                    justifyContent: "space-between",
                    gap: 1.5,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Button
                      variant="text"
                      onClick={() => setSelected(student)}
                      sx={{ textTransform: "none", fontWeight: 700, p: 0, minWidth: 0, textAlign: "left", fontSize: "1rem" }}
                    >
                      {formatPersonName(student)}
                    </Button>
                    <Typography variant="body2" color="text.secondary">
                      Roll / Enrolment: {student.enrollmentNumber}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                    <Button
                      variant={isPresent ? "contained" : "outlined"}
                      color="success"
                      size="medium"
                      disabled={Boolean(markingStudentId) || !list.subjectId}
                      startIcon={<CheckCircleOutline />}
                      onClick={() => void markAttendance(student, true)}
                      aria-pressed={isPresent}
                      aria-label={`Mark ${formatPersonName(student)} Present`}
                      sx={{ minHeight: 42, flex: { xs: 1, sm: "initial" }, minWidth: 112 }}
                    >
                      {isSavingThis && !isPresent ? "Saving..." : "Present"}
                    </Button>
                    <Button
                      variant={isAbsent ? "contained" : "outlined"}
                      color="error"
                      size="medium"
                      disabled={Boolean(markingStudentId) || !list.subjectId}
                      startIcon={<CancelOutlined />}
                      onClick={() => void markAttendance(student, false)}
                      aria-pressed={isAbsent}
                      aria-label={`Mark ${formatPersonName(student)} Absent`}
                      sx={{ minHeight: 42, flex: { xs: 1, sm: "initial" }, minWidth: 112 }}
                    >
                      {isSavingThis && !isAbsent ? "Saving..." : "Absent"}
                    </Button>
                  </Stack>
                </Box>
              );
            })}
          </List>
        )}
        {loadError && <Alert severity="error" action={<Button onClick={() => setMoreError(null)}>Retry</Button>}>{loadError}</Alert>}
        {nextPage && !loadError && <Box ref={sentinel} sx={{ py: 1.5, textAlign: "center" }}>
          <CircularProgress size={20} aria-label="Loading more students" />
        </Box>}
      </Paper>
    ) : (
      <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
        <TableContainer>
          <Table className="mobile-records" aria-label="Student list" sx={{ minWidth: 620 }}>
            <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
              <TableRow>{["Student name", "Enrollment number", "Email", "Phone number"].map(label =>
                <TableCell key={label}>{label}</TableCell>)}</TableRow>
            </TableHead>
            <TableBody>
              {list.items.map(student => <TableRow hover key={student.id}
                onClick={() => setSelected(student)}
                sx={{ cursor: "pointer", "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" } }}>
                <TableCell><Button variant="text" sx={{ textTransform: "none", fontWeight: 600, px: 0 }}
                  onClick={() => setSelected(student)}>{formatPersonName(student)}</Button></TableCell>
                <TableCell data-label="Enrollment number">{student.enrollmentNumber}</TableCell>
                <TableCell data-label="Email">{student.emailId || "—"}</TableCell>
                <TableCell data-label="Phone number">{student.phoneNumber || "—"}</TableCell>
              </TableRow>)}
              {!list.items.length && <TableRow><TableCell colSpan={4}>No students enrolled.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
        {readOnly ? <>
          {loadError && <Alert severity="error" action={<Button onClick={() => setMoreError(null)}>Retry</Button>}>{loadError}</Alert>}
          {nextPage && !loadError && <Box ref={sentinel} sx={{ py: 1, textAlign: "center" }}>
            <CircularProgress size={20} aria-label="Loading more students" />
          </Box>}
        </> : <TablePagination component="div" count={list.total} page={list.page - 1} rowsPerPage={list.pageSize}
          rowsPerPageOptions={Array.from(new Set([2, 5, 10, 25, 50, list.pageSize])).sort((a, b) => a - b)}
          onPageChange={(_, index) => paginate(index + 1, list.pageSize)}
          onRowsPerPageChange={event => paginate(1, Number(event.target.value))} />}
      </Paper>
    )}
    </>}
    <Dialog open={adding || Boolean(selected)} fullWidth maxWidth="sm" onClose={close} aria-labelledby="student-dialog-title">
    <DialogTitle id="student-dialog-title">{adding ? "Add student" : selected && formatPersonName(selected)}</DialogTitle>
    <DialogContent dividers>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {adding ? <>
        {groupType === "batches" && (
          <Tabs
            value={addMode}
            onChange={(_, nextMode: "new" | "existing") => {
              setAddMode(nextMode);
              setError("");
            }}
            sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}
          >
            <Tab label="New student" value="new" />
            <Tab label="Existing student" value="existing" />
          </Tabs>
        )}
        {groupType === "batches" && addMode === "existing" ? (
          <Stack component="form" id="existing-student-enrollment-form" spacing={2} onSubmit={submitExisting} sx={{ pt: 0.5 }}>
            <Typography color="text.secondary">{group?.name}</Typography>
            <TextField
              label="Search branch students"
              placeholder="Search by name, email, or enrollment number"
              value={branchSearch}
              onChange={(event) => setBranchSearch(event.target.value)}
              size="small"
            />
            {branchStudentsError ? (
              <Alert severity="error">{branchStudentsError}</Alert>
            ) : branchStudentsLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
                <CircularProgress size={24} aria-label="Loading branch students" />
              </Box>
            ) : branchStudents.length ? (
              <Paper variant="outlined" sx={{ maxHeight: 260, overflowY: "auto" }}>
                <List disablePadding aria-label="Branch students">
                  {branchStudents.map((student) => {
                    const currentPlacement = student.batchName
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
                          secondary={`${student.emailId || "No email"} · ${currentPlacement}`}
                        />
                      </ListItemButton>
                    );
                  })}
                </List>
              </Paper>
            ) : (
              <Typography color="text.secondary" sx={{ py: 1 }}>
                No eligible existing students found in this branch.
              </Typography>
            )}
            <TextField
              required
              name="enrollmentDate"
              label="Enrollment date"
              type="date"
              value={existingEnrollmentDate}
              onChange={(event) => setExistingEnrollmentDate(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
        ) : (
          <Stack component="form" id="student-enrollment-form" spacing={2} onSubmit={submit} sx={{ pt: 1 }}>
            <Typography color="text.secondary">{group?.name}</Typography>
            {fields.map(([key, label]) => <TextField required key={key} name={key} label={label}
              type={key === "emailId" ? "email" : ["phoneNumber", "guardianContact"].includes(key) ? "tel" : "text"} />)}
            <TextField required name="enrollmentDate" label="Enrollment date" type="date"
              defaultValue={new Date().toLocaleDateString("en-CA")} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
        )}
      </> : selected ? <Stack spacing={1}>
        {readOnly && list?.subjectId && <>
          <Tabs aria-label="Student information" value={studentTab}
            onChange={(_, value: "attendance" | "details") => setStudentTab(value)}>
            <Tab id="attendance-tab" aria-controls="attendance-panel" label="Attendance" value="attendance" />
            <Tab id="details-tab" aria-controls="details-panel" label="Student details" value="details" />
          </Tabs>
          <Box role="tabpanel" id="attendance-panel" aria-labelledby="attendance-tab" hidden={studentTab !== "attendance"}>
            <AttendanceCalendar path={`${rosterPath}/${selected.id}/attendance`}
          subjectId={list.subjectId} subjectName={list.subjects.find(subject => subject.subjectId === list.subjectId)?.subjectName} />
          </Box>
        </>}
        <Stack spacing={2.5} role={readOnly ? "tabpanel" : undefined} id="details-panel"
          aria-labelledby={readOnly ? "details-tab" : undefined}
          sx={{ pt: 1.5, display: readOnly && list?.subjectId && studentTab !== "details" ? "none" : "flex" }}>
          <Stack direction="row" alignItems="center" spacing={1.5}
            sx={{ p: 2, borderRadius: 2, bgcolor: "action.hover", borderLeft: 3, borderColor: "primary.main" }}>
            <BadgeOutlined color="primary" />
            <Box>
              <Typography variant="body2" color="text.secondary">Enrollment number</Typography>
              <Typography fontWeight={700} sx={{ letterSpacing: "0.04em", overflowWrap: "anywhere" }}>
                {selected.enrollmentNumber}
              </Typography>
            </Box>
          </Stack>
          <Box component="dl" sx={{ m: 0, display: "grid", gap: 2,
            gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
            {[["Email", selected.emailId], ["Phone number", selected.phoneNumber]].map(([label, value]) => <Box key={label}>
              <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
              <Typography component="dd" sx={{ m: 0, mt: 0.5, overflowWrap: "anywhere" }}>{value || "—"}</Typography>
            </Box>)}
          </Box>
          <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2 }}>
            <Stack direction="row" alignItems="center" spacing={1} mb={1}>
              <FamilyRestroomOutlined fontSize="small" color="primary" />
              <Typography component="h3" variant="subtitle2">Guardian contact</Typography>
            </Stack>
            {selected.guardians.length ? selected.guardians.map((guardian, index) => <Box key={index} sx={{ py: 0.75 }}>
              <Typography fontWeight={600}>{formatPersonName(guardian)}</Typography>
              <Typography variant="body2" color="text.secondary">{guardian.phoneNumber || "—"}</Typography>
            </Box>) : <Typography color="text.secondary">No guardian recorded.</Typography>}
          </Box>
        </Stack>
      </Stack> : null}
    </DialogContent>
    <DialogActions>
      <Button onClick={close} disabled={saving}>{adding ? "Cancel" : selected ? "Back to students" : "Close"}</Button>
      {adding && (groupType === "batches" && addMode === "existing" ? (
        <Button variant="contained" form="existing-student-enrollment-form" type="submit" disabled={saving || !selectedExistingId}>
          Add to batch
        </Button>
      ) : (
        <Button variant="contained" form="student-enrollment-form" type="submit" disabled={saving}>
          Enroll student
        </Button>
      ))}
    </DialogActions>
    </Dialog>
  </BranchWorkspace>;
}
