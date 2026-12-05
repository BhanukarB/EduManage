"use client";

import { useMemo, useState, type ReactElement } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import PersonOutlined from "@mui/icons-material/PersonOutlined";
import QuizOutlined from "@mui/icons-material/QuizOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from "@mui/material";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import dynamic from "next/dynamic";
const AttendanceCalendar = dynamic(() => import("@/components/teacher/attendance-calendar").then((mod) => mod.AttendanceCalendar));
import { StudentMaterialsTab } from "./student-materials-tab";
import { formatPersonName, formatSchedule } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type {
  StudentClassesResponse,
  StudentSubject,
  StudentSyllabusResponse,
} from "@/types/domain";

function formatTeacherName(subject: StudentSubject): string {
  return formatPersonName(
    { firstName: subject.teacherFirstName, lastName: subject.teacherLastName },
    "Not assigned",
  );
}

function groupLabel(groupType: "sections" | "batches", groupName: string): string {
  return `${groupType === "sections" ? "Section" : "Batch"} ${groupName}`;
}

export function StudentClassesPage({
  orgId,
  branchId,
  branchName,
}: {
  orgId: string;
  branchId: string;
  branchName: string | null;
}): ReactElement {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { data, error } = useApi<StudentClassesResponse>(
    `organisations/branches/${branchId}/student-classes`,
    { fallbackError: "Could not load your classes." },
  );
  const [manualSubtab, setManualSubtab] = useState<"syllabus" | "attendance" | "study-material" | "question-material" | null>(null);

  const selectedGroupType = searchParams.get("groupType");
  const selectedGroupId = searchParams.get("groupId");
  const selectedSubjectId = searchParams.get("subjectId");
  const tabParam = searchParams.get("tab");
  const materialIdParam = searchParams.get("materialId");
  const urlSubtab =
    tabParam === "study-material" ||
    tabParam === "question-material" ||
    tabParam === "attendance" ||
    tabParam === "syllabus"
      ? tabParam
      : "syllabus";
  const subtab = manualSubtab ?? urlSubtab;

  const selectedSubject = useMemo(() => {
    if (!data) return null;
    if (selectedGroupType && selectedGroupId && selectedSubjectId) {
      return (
        data.subjects.find(
          (item) =>
            item.groupType === selectedGroupType &&
            item.groupId === selectedGroupId &&
            item.subjectId === selectedSubjectId,
        ) ?? null
      );
    }
    if (selectedSubjectId) {
      return data.subjects.find((item) => item.subjectId === selectedSubjectId) ?? null;
    }
    if (materialIdParam && data.subjects.length > 0) {
      return data.subjects[0];
    }
    return null;
  }, [data, selectedGroupType, selectedGroupId, selectedSubjectId, materialIdParam]);

  const syllabusUrl = selectedSubject && subtab === "syllabus"
    ? `organisations/branches/${branchId}/student-classes/${selectedSubject.groupType}/${selectedSubject.groupId}/syllabus?${new URLSearchParams({ subjectId: selectedSubject.subjectId })}`
    : null;
  const { data: syllabusData, error: syllabusError } = useApi<StudentSyllabusResponse>(
    syllabusUrl,
    { fallbackError: "Could not load syllabus." },
  );
  const currentSyllabus = syllabusUrl ? { data: syllabusData ?? undefined, error: syllabusError ?? undefined } : null;

  function openSubject(subject: StudentSubject): void {
    const params = new URLSearchParams(searchParams.toString());
    params.set("groupType", subject.groupType);
    params.set("groupId", subject.groupId);
    params.set("subjectId", subject.subjectId);
    params.delete("tab");
    params.delete("materialId");
    setManualSubtab("syllabus");
    router.push(`${pathname}?${params.toString()}`);
  }

  function closeSubject(): void {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("groupType");
    params.delete("groupId");
    params.delete("subjectId");
    params.delete("tab");
    params.delete("materialId");
    setManualSubtab(null);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function clearNotificationParams(nextTab?: "syllabus" | "attendance" | "study-material" | "question-material"): void {
    if (nextTab) {
      setManualSubtab(nextTab);
    } else if (!manualSubtab) {
      setManualSubtab(urlSubtab);
    }
    if (!searchParams.has("materialId") && !searchParams.has("tab")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("materialId");
    params.delete("tab");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1200, mx: "auto", p: { xs: 2, md: 5 } }}>
      {!selectedSubject ? (
        <>
          <PageHeader
            title="My Classes"
            subtitle={branchName ? `${branchName} — Current class and subjects` : "Your current class and subjects"}
          />
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {!data && !error && <PanelLoading padding={10} />}
          {data && (
            <Stack spacing={3}>
              {data.enrollments.length === 0 ? (
                <Alert severity="info">
                  You do not have an active class enrollment for the current academic session.
                </Alert>
              ) : (
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: {
                      xs: "1fr",
                      md: data.enrollments.length > 1 ? "1fr 1fr" : "1fr",
                    },
                    gap: 2,
                  }}
                >
                  {data.enrollments.map((enrollment) => (
                    <Paper
                      key={enrollment.orgStudentId}
                      variant="outlined"
                      sx={{
                        p: { xs: 2.5, md: 3 },
                        borderRadius: "12px",
                        borderLeft: "4px solid",
                        borderLeftColor: "primary.main",
                      }}
                    >
                      <Stack
                        direction={{ xs: "column", sm: "row" }}
                        justifyContent="space-between"
                        alignItems={{ xs: "flex-start", sm: "center" }}
                        spacing={1.5}
                      >
                        <Box>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <SchoolOutlined color="primary" fontSize="small" />
                            <Typography variant="overline" color="primary.main" fontWeight={700}>
                              CURRENTLY STUDYING IN
                            </Typography>
                          </Stack>
                          <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>
                            {enrollment.className} ({enrollment.classCode})
                          </Typography>
                          <Typography color="text.secondary" sx={{ mt: 0.25 }}>
                            {groupLabel(enrollment.groupType, enrollment.groupName)}
                            {data.activeAcademicSession?.sessionName
                              ? ` · ${data.activeAcademicSession.sessionName}`
                              : ""}
                          </Typography>
                        </Box>
                        <Chip
                          label={`Enrollment #${enrollment.enrollmentNumber}`}
                          variant="outlined"
                          size="small"
                        />
                      </Stack>
                    </Paper>
                  ))}
                </Box>
              )}

              <Box>
                <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>
                  Subjects
                </Typography>
                {!data.activeAcademicSession ? (
                  <Alert severity="info">No active academic session is set for this organisation.</Alert>
                ) : data.subjects.length === 0 ? (
                  <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
                    <Typography color="text.secondary">
                      No subjects are assigned to your {data.enrollments[0]?.groupType === "batches" ? "batch" : "section"} for the current academic session yet.
                    </Typography>
                  </Paper>
                ) : (
                  <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
                    <TableContainer>
                      <Table className="mobile-records" aria-label="My current subjects" sx={{ minWidth: 640 }}>
                        <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                          <TableRow>
                            <TableCell>Subject</TableCell>
                            <TableCell>Code</TableCell>
                            <TableCell>Section / Batch</TableCell>
                            <TableCell>Teacher</TableCell>
                            <TableCell>Schedule</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {data.subjects.map((subject) => (
                            <TableRow
                              key={`${subject.groupType}-${subject.groupId}-${subject.subjectId}`}
                              hover
                              tabIndex={0}
                              role="button"
                              aria-label={`Open ${subject.subjectName}`}
                              onClick={() => openSubject(subject)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  openSubject(subject);
                                }
                              }}
                              sx={{
                                cursor: "pointer",
                                "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" },
                              }}
                            >
                              <TableCell sx={{ fontWeight: 600, color: "primary.main" }}>
                                {subject.subjectName}
                              </TableCell>
                              <TableCell data-label="Code">{subject.subjectCode}</TableCell>
                              <TableCell data-label="Section / Batch">
                                {groupLabel(subject.groupType, subject.groupName)}
                              </TableCell>
                              <TableCell data-label="Teacher">{formatTeacherName(subject)}</TableCell>
                              <TableCell data-label="Schedule">
                                {formatSchedule(subject.startTime, subject.endTime)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                )}
              </Box>
            </Stack>
          )}
        </>
      ) : (
        <Stack spacing={2.5}>
          <Box>
            <Button
              startIcon={<ArrowBackOutlined />}
              onClick={closeSubject}
              sx={{ mb: 1 }}
            >
              Back to My Classes
            </Button>
            <PageHeader
              title={selectedSubject.subjectName}
              subtitle={`${selectedSubject.className} (${selectedSubject.classCode}) · ${groupLabel(selectedSubject.groupType, selectedSubject.groupName)} · ${selectedSubject.subjectCode}`}
            />
          </Box>

          <Paper
            variant="outlined"
            sx={{
              p: { xs: 2.5, md: 3 },
              borderRadius: "12px",
              borderLeft: "4px solid",
              borderLeftColor: "primary.main",
            }}
          >
            <Stack direction="row" spacing={1.5} alignItems="center">
              <PersonOutlined color="primary" />
              <Box>
                <Typography variant="overline" color="primary.main" fontWeight={700} display="block">
                  SUBJECT TEACHER
                </Typography>
                <Typography variant="h6" fontWeight={700}>
                  {formatTeacherName(selectedSubject)}
                </Typography>
                {selectedSubject.teacherEmail && (
                  <Typography variant="body2" color="text.secondary">
                    {selectedSubject.teacherEmail}
                  </Typography>
                )}
              </Box>
            </Stack>
          </Paper>

          <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
            <Tabs
              aria-label="Subject details"
              value={subtab}
              onChange={(_, value: "syllabus" | "attendance" | "study-material" | "question-material") => clearNotificationParams(value)}
            >
              <Tab
                id="student-syllabus-tab"
                aria-controls="student-syllabus-panel"
                icon={<MenuBookOutlined fontSize="small" />}
                iconPosition="start"
                label="Syllabus"
                value="syllabus"
              />
              <Tab
                id="student-attendance-tab"
                aria-controls="student-attendance-panel"
                icon={<CalendarMonthOutlined fontSize="small" />}
                iconPosition="start"
                label="My Attendance"
                value="attendance"
              />
              <Tab
                id="student-study-material-tab"
                aria-controls="student-study-material-panel"
                icon={<DescriptionOutlined fontSize="small" />}
                iconPosition="start"
                label="Study Material"
                value="study-material"
              />
              <Tab
                id="student-question-material-tab"
                aria-controls="student-question-material-panel"
                icon={<QuizOutlined fontSize="small" />}
                iconPosition="start"
                label="Question Material"
                value="question-material"
              />
            </Tabs>
          </Box>

          <Box
            role="tabpanel"
            id="student-syllabus-panel"
            aria-labelledby="student-syllabus-tab"
            hidden={subtab !== "syllabus"}
          >
            {subtab === "syllabus" && (
              <>
                {currentSyllabus?.error && <Alert severity="error" sx={{ mb: 2 }}>{currentSyllabus.error}</Alert>}
                {!currentSyllabus ? (
                  <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
                    <CircularProgress size={24} aria-label="Loading syllabus" />
                  </Box>
                ) : currentSyllabus.error ? null : !currentSyllabus.data || currentSyllabus.data.topics.length === 0 ? (
                  <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
                    <Typography color="text.secondary">
                      No syllabus has been set for this subject yet.
                    </Typography>
                  </Paper>
                ) : (
                  <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
                    <TableContainer>
                      <Table className="mobile-records" aria-label="Subject syllabus" sx={{ minWidth: 640 }}>
                        <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                          <TableRow>
                            <TableCell>Topic</TableCell>
                            <TableCell>Details</TableCell>
                            <TableCell>Status</TableCell>
                            <TableCell>Dates</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {currentSyllabus.data.topics.map((topic) => {
                            const isCompleted = Boolean(topic.coveredOn);
                            const isStarted = Boolean(topic.startedOn);
                            return (
                              <TableRow
                                key={topic.id}
                                sx={{ "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" } }}
                              >
                                <TableCell sx={{ fontWeight: 600 }}>{topic.topic}</TableCell>
                                <TableCell data-label="Details">{topic.details || "—"}</TableCell>
                                <TableCell data-label="Status">
                                  {isCompleted ? (
                                    <Chip label="Completed" color="success" size="small" />
                                  ) : isStarted ? (
                                    <Chip label="In progress" color="info" size="small" />
                                  ) : (
                                    <Chip label="Not started" size="small" variant="outlined" />
                                  )}
                                </TableCell>
                                <TableCell data-label="Dates">
                                  {isCompleted ? (
                                    <Typography variant="caption" color="text.secondary">
                                      Started: {topic.startedOn} · Completed: {topic.coveredOn}
                                    </Typography>
                                  ) : isStarted ? (
                                    <Typography variant="caption" color="text.secondary">
                                      Started: {topic.startedOn}
                                    </Typography>
                                  ) : (
                                    "—"
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                )}
              </>
            )}
          </Box>

          <Box
            role="tabpanel"
            id="student-attendance-panel"
            aria-labelledby="student-attendance-tab"
            hidden={subtab !== "attendance"}
          >
            {subtab === "attendance" && (
              <AttendanceCalendar
                path={`organisations/branches/${branchId}/student-classes/${selectedSubject.groupType}/${selectedSubject.groupId}/attendance`}
                subjectId={selectedSubject.subjectId}
                subjectName={selectedSubject.subjectName}
              />
            )}
          </Box>

          <Box
            role="tabpanel"
            id="student-study-material-panel"
            aria-labelledby="student-study-material-tab"
            hidden={subtab !== "study-material"}
          >
            {subtab === "study-material" && (
              <StudentMaterialsTab
                branchId={branchId}
                groupType={selectedSubject.groupType}
                groupId={selectedSubject.groupId}
                subjectId={selectedSubject.subjectId}
                materialType={2}
                autoOpenMaterialId={materialIdParam}
                onAutoOpened={() => clearNotificationParams()}
              />
            )}
          </Box>

          <Box
            role="tabpanel"
            id="student-question-material-panel"
            aria-labelledby="student-question-material-tab"
            hidden={subtab !== "question-material"}
          >
            {subtab === "question-material" && (
              <StudentMaterialsTab
                branchId={branchId}
                groupType={selectedSubject.groupType}
                groupId={selectedSubject.groupId}
                subjectId={selectedSubject.subjectId}
                materialType={1}
                autoOpenMaterialId={materialIdParam}
                onAutoOpened={() => clearNotificationParams()}
              />
            )}
          </Box>
        </Stack>
      )}
    </Box>
  );
}
