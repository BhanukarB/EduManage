"use client";

import { PanelLoading } from "@/components/common/panel-loading";
import { type ReactElement, useEffect, useState } from "react";
import { Alert, Box, Breadcrumbs, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Link as MuiLink, ListItem, List, ListItemButton, MenuItem, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Tabs, TextField, ListItemText, Paper, Typography } from "@mui/material";
import ArrowBack from "@mui/icons-material/ArrowBack";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
const CreateSectionDialog = dynamic(() => import("./section-management").then((mod) => mod.CreateSectionDialog));
import { BranchClassSyllabusTab } from "./branch-class-syllabus-tab";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { readBranchClasses, readBranchIdentity, type BranchSummary } from "./branch-data";
import { PageHeader } from "@/components/common/page-header";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { formatDateLabel, formatPersonName, sessionLabel } from "@/lib/formatters";
import { useActiveContextQuery } from "@/lib/active-context";
import type { AcademicSession, BranchClass, ClassBatch, ClassSection } from "@/types/domain";

interface BatchFormState {
  academicSessionId: string;
  batchCode: string;
  batchName: string;
  startDate: string;
  endDate: string;
  capacity: string;
  dailyStartTime: string;
  dailyEndTime: string;
}

interface ClassStudentItem {
  id: string;
  userId: string;
  enrollmentNumber: string;
  firstName: string;
  middleName: string | null;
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

interface ClassStudentPage {
  items: ClassStudentItem[];
  total: number;
  page: number;
  pageSize: number;
}

interface StudentEditFormState {
  classId: string;
  batchId: string;
  sectionId: string;
}

const emptyBatchForm: BatchFormState = {
  academicSessionId: "",
  batchCode: "",
  batchName: "",
  startDate: "",
  endDate: "",
  capacity: "40",
  dailyStartTime: "",
  dailyEndTime: "",
};

export function BranchClassDetailsPage({ orgId, branchId, classId }: { orgId: string; branchId: string; classId: string }): ReactElement {
  const router = useRouter();
  const contextQuery = useActiveContextQuery();
  const [sessionId, setSessionId] = useState("");
  const [branch, setBranch] = useState<BranchSummary["branch"] | null>(null);
  const [classItem, setClassItem] = useState<BranchClass | null>(null);
  const [addingSection, setAddingSection] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<ClassBatch | null>(null);
  const [batchForm, setBatchForm] = useState<BatchFormState>(emptyBatchForm);
  const [batchFormError, setBatchFormError] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState<"groups" | "students" | "syllabus">("groups");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentPage, setStudentPage] = useState(1);
  const [studentPageSize, setStudentPageSize] = useState(10);
  const [editingStudent, setEditingStudent] = useState<ClassStudentItem | null>(null);
  const [studentForm, setStudentForm] = useState<StudentEditFormState>({
    classId: "",
    batchId: "",
    sectionId: "",
  });
  const [studentFormError, setStudentFormError] = useState<string | null>(null);
  const [savingStudent, setSavingStudent] = useState(false);

  useEffect(() => {
    let active = true;
    const loadClass = async (): Promise<void> => {
      try {
        const [identity, classes] = await Promise.all([
          readBranchIdentity(orgId, branchId),
          readBranchClasses(orgId, branchId, classId),
        ]);
        if (!active) return;
        const selected = classes.find((item) => item.id === classId);
        if (!selected) throw new Error("This class is not assigned to the branch.");
        setBranch(identity);
        setClassItem(selected);
      } catch (reason) {
        if (active) setError(extractErrorMessage(reason, "Could not load class details."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadClass();
    return () => { active = false; };
  }, [orgId, branchId, classId]);

  const needsSessions = Boolean(branch && (branch.type !== 1 || activeTab === "students"));
  const { data: sessions, error: sessionError } = useApi<AcademicSession[]>(
    needsSessions ? "organisations/academic-sessions" : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load academic sessions." },
  );

  const isSchool = branch?.type === 1;
  const relationName = isSchool ? "Sections" : "Batches";
  const activeOrgSession = sessions?.find(item => item.status === 1);
  const selectedSession = sessions?.find(item => item.id === sessionId)
    ?? activeOrgSession
    ?? sessions?.[0];
  const activeSessionId = selectedSession?.id ?? "";
  const isSelectedSessionActive = selectedSession?.status === undefined || selectedSession.status === 1;
  const formSession = sessions?.find(item => item.id === batchForm.academicSessionId);
  const isFormSessionActive = formSession ? (formSession.status === undefined || formSession.status === 1) : false;

  const base = `organisations/branches/${branchId}`;
  const classQuery = `classId=${encodeURIComponent(classId)}`;
  const { data: sectionsData, setData: setSections, loading: sectionsLoading, error: sectionsError } = useApi<ClassSection[]>(
    branch && classItem && isSchool ? `${base}/class-sections?${classQuery}` : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load class groups." },
  );
  const { data: batchesData, setData: setBatches, loading: batchesLoading, error: batchesError } = useApi<ClassBatch[]>(
    branch && classItem && !isSchool && selectedSession ? `${base}/${selectedSession.id}/class-batches?${classQuery}` : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load class groups." },
  );
  const sections = sectionsData ?? [];
  const batches = batchesData ?? [];
  const relationsLoading = !branch || !classItem || (isSchool ? sectionsLoading : (!sessions || batchesLoading));
  const relationError = isSchool ? sectionsError : batchesError;

  const studentParams = new URLSearchParams({
    page: String(studentPage),
    pageSize: String(studentPageSize),
    classId,
  });
  if (studentSearch.trim()) studentParams.set("search", studentSearch.trim());
  const { data: studentsData, loading: studentsLoading, error: studentsError, reload: reloadStudents } = useApi<ClassStudentPage>(
    activeTab === "students" && branch && classItem ? `organisations/branches/${branchId}/students?${studentParams}` : null,
    { fallbackError: "Could not load students for this class." },
  );

  const { data: branchClassesData } = useApi<BranchClass[]>(
    editingStudent && branch ? `organisations/branches/${branchId}/classes` : null,
    { maxAgeMs: 30_000 },
  );
  const branchClasses = branchClassesData ?? [];

  const { data: targetSectionsData, loading: targetSectionsLoading, error: targetSectionsError } = useApi<ClassSection[]>(
    editingStudent && isSchool && studentForm.classId
      ? `${base}/class-sections?classId=${encodeURIComponent(studentForm.classId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load sections for the selected class." },
  );
  const { data: targetBatchesData, loading: targetBatchesLoading, error: targetBatchesError } = useApi<ClassBatch[]>(
    editingStudent && !isSchool && activeOrgSession && studentForm.classId
      ? `${base}/${activeOrgSession.id}/class-batches?classId=${encodeURIComponent(studentForm.classId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load batches for the selected class." },
  );
  const targetSections = targetSectionsData ?? [];
  const targetBatches = targetBatchesData ?? [];
  const targetGroupsLoading = isSchool ? targetSectionsLoading : targetBatchesLoading;
  const effectiveSectionId = targetSections.some((row) => row.id === studentForm.sectionId)
    ? studentForm.sectionId
    : (targetSections[0]?.id ?? "");
  const effectiveBatchId = targetBatches.some((row) => row.id === studentForm.batchId)
    ? studentForm.batchId
    : (targetBatches[0]?.id ?? "");

  const openStudentDialog = (student: ClassStudentItem): void => {
    setEditingStudent(student);
    setStudentForm({
      classId: student.classId,
      batchId: student.batchId ?? "",
      sectionId: student.sectionId ?? "",
    });
    setStudentFormError(null);
  };

  const saveStudent = async (): Promise<void> => {
    if (!editingStudent) return;
    if (!activeOrgSession) {
      setStudentFormError("An active academic session is required to update a student.");
      return;
    }
    if (!studentForm.classId) {
      setStudentFormError("Class is required.");
      return;
    }
    if (isSchool ? !effectiveSectionId : !effectiveBatchId) {
      setStudentFormError(isSchool ? "Choose a section for this student." : "Choose a batch for this student.");
      return;
    }

    setSavingStudent(true);
    setStudentFormError(null);
    try {
      await api(`organisations/branches/${branchId}/students/${editingStudent.id}`, {
        method: "PUT",
        body: JSON.stringify({
          classId: studentForm.classId,
          academicSessionId: activeOrgSession.id,
          ...(isSchool ? { sectionId: effectiveSectionId } : { batchId: effectiveBatchId }),
        }),
      });
      setEditingStudent(null);
      reloadStudents();
      setNotice("Student updated.");
    } catch (reason) {
      setStudentFormError(extractErrorMessage(reason, "Could not update student."));
    } finally {
      setSavingStudent(false);
    }
  };

  const openBatchDialog = (batch?: ClassBatch): void => {
    setEditingBatch(batch ?? null);
    setBatchForm(batch ? {
      academicSessionId: batch.academicSessionId,
      batchCode: batch.batchCode,
      batchName: batch.batchName ?? "",
      startDate: formatDateLabel(batch.startDate) ?? "",
      endDate: formatDateLabel(batch.endDate) ?? "",
      capacity: String(batch.capacity),
      dailyStartTime: batch.dailyStartTime ?? "",
      dailyEndTime: batch.dailyEndTime ?? "",
    } : {
      ...emptyBatchForm,
      academicSessionId: activeSessionId,
    });
    setBatchFormError(null);
    setBatchDialogOpen(true);
  };

  const saveBatch = async (): Promise<void> => {
    const targetSessionId = editingBatch ? editingBatch.academicSessionId : batchForm.academicSessionId;
    if (!targetSessionId) {
      setBatchFormError("An academic session is required before saving a batch.");
      return;
    }
    const targetSession = sessions?.find((item) => item.id === targetSessionId);
    if (targetSession && targetSession.status !== undefined && targetSession.status !== 1) {
      setBatchFormError("Changes can only be made for the active academic session.");
      return;
    }
    const batchCode = batchForm.batchCode.trim();
    const capacity = Number(batchForm.capacity);
    if (!batchCode || !batchForm.startDate || !batchForm.endDate || !Number.isInteger(capacity) || capacity < 1) {
      setBatchFormError("Batch code, start date, end date, and a valid capacity are required.");
      return;
    }
    if (batchForm.endDate < batchForm.startDate) {
      setBatchFormError("End date must be on or after start date.");
      return;
    }

    setSavingBatch(true);
    setBatchFormError(null);
    try {
      const payload = {
        ...(editingBatch ? {} : { classId }),
        batchCode,
        batchName: batchForm.batchName.trim() || null,
        startDate: batchForm.startDate,
        endDate: batchForm.endDate,
        capacity,
        ...(batchForm.dailyStartTime ? { dailyStartTime: batchForm.dailyStartTime } : {}),
        ...(batchForm.dailyEndTime ? { dailyEndTime: batchForm.dailyEndTime } : {}),
      };
      if (editingBatch) {
        const updated = await api<ClassBatch>(
          `organisations/branches/${branchId}/${targetSessionId}/class-batches/update/${editingBatch.id}`,
          { method: "PUT", body: JSON.stringify(payload) },
        );
        setBatches((current) => (current ?? []).map((row) => (row.id === updated.id ? updated : row)));
        setBatchDialogOpen(false);
        setNotice("Batch updated.");
      } else {
        const created = await api<ClassBatch>(
          `organisations/branches/${branchId}/${targetSessionId}/class-batches/create`,
          { method: "POST", body: JSON.stringify(payload) },
        );
        if (targetSessionId === activeSessionId) {
          setBatches((current) => [created, ...(current ?? [])]);
        }
        setBatchDialogOpen(false);
        setNotice("Batch created.");
      }
    } catch (reason) {
      setBatchFormError(extractErrorMessage(reason, editingBatch ? "Could not update batch." : "Could not create batch."));
    } finally {
      setSavingBatch(false);
    }
  };

  return <BranchWorkspace>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}><MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">Dashboard</MuiLink><MuiLink component={Link} href={`/classes${contextQuery}`} underline="hover" color="inherit">Classes</MuiLink><Typography color="text.primary">{classItem?.className ?? "Class details"}</Typography></Breadcrumbs>
      <Button component={Link} href={`/classes${contextQuery}`} startIcon={<ArrowBack />} sx={{ mb: 2 }}>
        Back to Classes
      </Button>
      {error && <Alert severity="error">{error}</Alert>}
      {loading ? <PanelLoading padding={12} /> : classItem && <>
        <PageHeader title={classItem.className} subtitle={`Class code: ${classItem.classCode}`} />
        <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px", mb: 3 }}><Typography variant="h6" fontWeight={700}>Class details</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>{classItem.description || "No description provided."}</Typography></Paper>
        <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
          <Box sx={{ borderBottom: 1, borderColor: "divider", mb: 2 }}>
            <Tabs
              value={activeTab}
              onChange={(_, nextTab: "groups" | "students" | "syllabus") => setActiveTab(nextTab)}
              aria-label="Class sections, students, and syllabus"
            >
              <Tab label={relationName} value="groups" />
              <Tab label="Students" value="students" />
              <Tab label="Syllabus" value="syllabus" />
            </Tabs>
          </Box>
          {activeTab === "groups" ? (
            <>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2} sx={{ mb: 1 }}>
                <Typography variant="h6" fontWeight={700}>{relationName}</Typography>
                {isSchool ? (
                  <Button variant="contained" size="small" disabled={relationsLoading} onClick={() => setAddingSection(true)}>Add section</Button>
                ) : (
                  <Button variant="contained" size="small" disabled={relationsLoading || !activeSessionId || !isSelectedSessionActive} onClick={() => openBatchDialog()}>
                    Add batch
                  </Button>
                )}
              </Stack>
              {!isSchool && sessions && sessions.length > 0 && (
                <TextField
                  select
                  size="small"
                  label="Academic session"
                  sx={{ my: 2, minWidth: 240 }}
                  value={activeSessionId}
                  onChange={(event) => setSessionId(event.target.value)}
                >
                  {sessions.map((session) => (
                    <MenuItem key={session.id} value={session.id}>{sessionLabel(session)}</MenuItem>
                  ))}
                </TextField>
              )}
              {!isSchool && sessions && sessions.length === 0 && (
                <Alert severity="info" sx={{ my: 2 }}>
                  No academic sessions have been created for this organisation yet.
                </Alert>
              )}
              {!isSchool && selectedSession && !isSelectedSessionActive && (
                <Alert severity="info" sx={{ mb: 2 }}>
                  Viewing an inactive academic session. You can browse records, but adding or updating data is only allowed in the active academic session.
                </Alert>
              )}
              {(!isSchool && sessionError) || relationError ? <Alert severity="error">{(!isSchool && sessionError) || relationError}</Alert> : relationsLoading ? <CircularProgress size={24} /> : isSchool ? sections.length ? <List disablePadding>{sections.map(section => (
                <ListItem key={section.id} divider disablePadding>
                  <ListItemButton component={Link} href={`/classes/${classId}/sections/${section.id}${contextQuery}`}>
                    <ListItemText primary={`Section ${section.sectionCode}`} secondary={`Capacity: ${section.capacity} · ${section.status === 1 ? "Active" : "Inactive"}`} />
                  </ListItemButton>
                </ListItem>
              ))}</List> : <Typography color="text.secondary" sx={{ py: 3 }}>No sections are linked to this class yet.</Typography> : batches.length ? (
                <TableContainer sx={{ border: "1px solid", borderColor: "grey.300", borderRadius: 2, overflowX: "auto" }}>
                  <Table className="mobile-records" aria-label="Batches" sx={{ minWidth: 620 }}>
                    <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700, borderBottom: "1px solid", borderColor: "grey.300" } }}>
                      <TableRow>
                        <TableCell scope="col">Batch name</TableCell>
                        <TableCell scope="col">Batch code</TableCell>
                        <TableCell scope="col">Start date</TableCell>
                        <TableCell scope="col">End date</TableCell>
                        <TableCell scope="col">Capacity</TableCell>
                        <TableCell scope="col" align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {batches.map((batch) => {
                        const batchHref = `/classes/${classId}/batches/${batch.id}/students${contextQuery}`;
                        const batchName = batch.batchName?.trim() || "";
                        const start = formatDateLabel(batch.startDate) ?? "—";
                        const end = formatDateLabel(batch.endDate) ?? "—";
                        return (
                          <TableRow
                            hover
                            key={batch.id}
                            onClick={() => router.push(batchHref)}
                            sx={{
                              cursor: "pointer",
                              "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" },
                              "&:last-child > td": { borderBottom: 0 },
                            }}
                          >
                            <TableCell>
                              {batchName ? (
                                <MuiLink
                                  component={Link}
                                  href={batchHref}
                                  underline="hover"
                                  sx={{ fontWeight: 600 }}
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  {batchName}
                                </MuiLink>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell data-label="Batch code">
                              {batchName ? (
                                batch.batchCode
                              ) : (
                                <MuiLink
                                  component={Link}
                                  href={batchHref}
                                  underline="hover"
                                  sx={{ fontWeight: 600 }}
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  {batch.batchCode}
                                </MuiLink>
                              )}
                            </TableCell>
                            <TableCell data-label="Start date">{start}</TableCell>
                            <TableCell data-label="End date">{end}</TableCell>
                            <TableCell data-label="Capacity">{batch.capacity}</TableCell>
                            <TableCell data-label="Actions" align="right" onClick={(event) => event.stopPropagation()}>
                              <Button size="small" disabled={!isSelectedSessionActive} onClick={() => openBatchDialog(batch)}>
                                Edit
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Typography color="text.secondary" sx={{ py: 3 }}>No batches are linked to this class yet.</Typography>
              )}
            </>
          ) : activeTab === "students" ? (
            <Stack spacing={2}>
              <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} justifyContent="space-between" spacing={2}>
                <Typography variant="h6" fontWeight={700}>Students</Typography>
                <TextField
                  size="small"
                  label="Search students"
                  placeholder="Name, email, or enrollment number"
                  value={studentSearch}
                  onChange={(event) => {
                    setStudentSearch(event.target.value);
                    setStudentPage(1);
                  }}
                  sx={{ minWidth: { xs: "100%", sm: 280 } }}
                />
              </Stack>
              {sessionError && <Alert severity="error">{sessionError}</Alert>}
              {!activeOrgSession && sessions && (
                <Alert severity="info">
                  No active academic session found. Moving or updating students is only allowed in an active academic session.
                </Alert>
              )}
              {studentsError ? (
                <Alert severity="error">{studentsError}</Alert>
              ) : studentsLoading ? (
                <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
                  <CircularProgress size={24} aria-label="Loading students" />
                </Box>
              ) : (
                <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
                  <TableContainer>
                    <Table className="mobile-records" aria-label="Class students" sx={{ minWidth: 680 }}>
                      <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                        <TableRow>
                          <TableCell scope="col">Student name</TableCell>
                          <TableCell scope="col">Enrollment number</TableCell>
                          <TableCell scope="col">Email</TableCell>
                          <TableCell scope="col">Phone number</TableCell>
                          <TableCell scope="col">{isSchool ? "Section" : "Batch"}</TableCell>
                          <TableCell scope="col" align="right">Actions</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {studentsData?.items.map((student) => (
                          <TableRow
                            hover
                            key={student.id}
                            sx={{ "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" } }}
                          >
                            <TableCell sx={{ fontWeight: 600 }}>{formatPersonName(student)}</TableCell>
                            <TableCell data-label="Enrollment number">{student.enrollmentNumber}</TableCell>
                            <TableCell data-label="Email">{student.emailId || "—"}</TableCell>
                            <TableCell data-label="Phone number">{student.phoneNumber || "—"}</TableCell>
                            <TableCell data-label={isSchool ? "Section" : "Batch"}>
                              {isSchool
                                ? (student.sectionCode ? `Section ${student.sectionCode}` : "—")
                                : (student.batchName || "—")}
                            </TableCell>
                            <TableCell data-label="Actions" align="right">
                              <Button
                                size="small"
                                disabled={!activeOrgSession}
                                onClick={() => openStudentDialog(student)}
                              >
                                Update
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                        {!studentsData?.items.length && (
                          <TableRow>
                            <TableCell colSpan={6}>No active students found in this class.</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  {studentsData && (
                    <TablePagination
                      component="div"
                      count={studentsData.total}
                      page={studentsData.page - 1}
                      rowsPerPage={studentsData.pageSize}
                      rowsPerPageOptions={Array.from(new Set([5, 10, 25, 50, studentsData.pageSize])).sort((a, b) => a - b)}
                      onPageChange={(_, index) => setStudentPage(index + 1)}
                      onRowsPerPageChange={(event) => {
                        setStudentPage(1);
                        setStudentPageSize(Number(event.target.value));
                      }}
                    />
                  )}
                </Paper>
              )}
            </Stack>
          ) : (
            <BranchClassSyllabusTab
              orgId={orgId}
              branchId={branchId}
              classId={classId}
              onSaved={(message) => setNotice(message)}
            />
          )}
        </Paper>
      </>}
      {addingSection && <CreateSectionDialog base={`organisations/branches/${branchId}`} classId={classId}
        onClose={() => setAddingSection(false)} onCreated={section => {
          setSections(current => [section, ...(current ?? [])]);
          setAddingSection(false);
          setNotice(`Section ${section.sectionCode} created.`);
        }} />}
      <Dialog open={batchDialogOpen} onClose={() => !savingBatch && setBatchDialogOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{editingBatch ? "Update batch" : "Create batch"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {batchFormError && <Alert severity="error">{batchFormError}</Alert>}
            {!editingBatch && sessions && sessions.length > 0 && (
              <TextField
                select
                required
                label="Academic session"
                value={batchForm.academicSessionId}
                onChange={(event) => setBatchForm({ ...batchForm, academicSessionId: event.target.value })}
              >
                {sessions.map((session) => (
                  <MenuItem key={session.id} value={session.id}>{sessionLabel(session)}</MenuItem>
                ))}
              </TextField>
            )}
            {!editingBatch && formSession && !isFormSessionActive && (
              <Alert severity="warning">
                Selected session is inactive. Changes can only be made for the active academic session.
              </Alert>
            )}
            <TextField
              required
              label="Batch code"
              value={batchForm.batchCode}
              onChange={(event) => setBatchForm({ ...batchForm, batchCode: event.target.value })}
            />
            <TextField
              label="Batch name"
              value={batchForm.batchName}
              onChange={(event) => setBatchForm({ ...batchForm, batchName: event.target.value })}
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                required
                fullWidth
                type="date"
                label="Start date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={batchForm.startDate}
                onChange={(event) => setBatchForm({ ...batchForm, startDate: event.target.value })}
              />
              <TextField
                required
                fullWidth
                type="date"
                label="End date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={batchForm.endDate}
                onChange={(event) => setBatchForm({ ...batchForm, endDate: event.target.value })}
              />
            </Stack>
            <TextField
              required
              type="number"
              label="Capacity"
              slotProps={{ htmlInput: { min: 1 } }}
              value={batchForm.capacity}
              onChange={(event) => setBatchForm({ ...batchForm, capacity: event.target.value })}
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <TextField
                fullWidth
                type="time"
                label="Daily start time"
                slotProps={{ inputLabel: { shrink: true } }}
                value={batchForm.dailyStartTime}
                onChange={(event) => setBatchForm({ ...batchForm, dailyStartTime: event.target.value })}
              />
              <TextField
                fullWidth
                type="time"
                label="Daily end time"
                slotProps={{ inputLabel: { shrink: true } }}
                value={batchForm.dailyEndTime}
                onChange={(event) => setBatchForm({ ...batchForm, dailyEndTime: event.target.value })}
              />
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBatchDialogOpen(false)} disabled={savingBatch}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => void saveBatch()}
            disabled={
              savingBatch ||
              (!editingBatch && !isFormSessionActive) ||
              !batchForm.batchCode.trim() ||
              !batchForm.startDate ||
              !batchForm.endDate ||
              Number(batchForm.capacity) < 1
            }
          >
            {editingBatch ? "Save changes" : "Create batch"}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={Boolean(editingStudent)} onClose={() => !savingStudent && setEditingStudent(null)} fullWidth maxWidth="sm" aria-labelledby="update-student-dialog-title">
        <DialogTitle id="update-student-dialog-title">Update student</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {(studentFormError || targetSectionsError || targetBatchesError) && (
              <Alert severity="error">{studentFormError ?? targetSectionsError ?? targetBatchesError}</Alert>
            )}
            {editingStudent && (
              <Box>
                <Typography fontWeight={600}>{formatPersonName(editingStudent)}</Typography>
                <Typography variant="body2" color="text.secondary">
                  Enrollment number: {editingStudent.enrollmentNumber}
                </Typography>
              </Box>
            )}
            <TextField
              select
              required
              label="Class"
              value={studentForm.classId}
              onChange={(event) => {
                setStudentFormError(null);
                setStudentForm({ ...studentForm, classId: event.target.value, batchId: "", sectionId: "" });
              }}
            >
              {branchClasses.map((item) => (
                <MenuItem key={item.id} value={item.id}>{item.className} ({item.classCode})</MenuItem>
              ))}
            </TextField>
            {isSchool ? (
              <TextField
                select
                required
                label="Section"
                value={effectiveSectionId}
                disabled={targetGroupsLoading || !targetSections.length}
                helperText={!targetGroupsLoading && !targetSections.length ? "No sections available for this class." : undefined}
                onChange={(event) => setStudentForm({ ...studentForm, sectionId: event.target.value })}
              >
                {targetSections.map((section) => (
                  <MenuItem key={section.id} value={section.id}>Section {section.sectionCode}</MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField
                select
                required
                label="Batch"
                value={effectiveBatchId}
                disabled={targetGroupsLoading || !targetBatches.length}
                helperText={!targetGroupsLoading && !targetBatches.length ? "No batches available in the active session for this class." : undefined}
                onChange={(event) => setStudentForm({ ...studentForm, batchId: event.target.value })}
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
          <Button onClick={() => setEditingStudent(null)} disabled={savingStudent}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => void saveStudent()}
            disabled={
              savingStudent ||
              targetGroupsLoading ||
              !studentForm.classId ||
              (isSchool ? !effectiveSectionId : !effectiveBatchId)
            }
          >
            Save changes
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
  </BranchWorkspace>;
}
