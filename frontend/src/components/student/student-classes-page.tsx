"use client";

import { useMemo, useState, type ReactElement } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ArrowBackOutlined from "@mui/icons-material/ArrowBackOutlined";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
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
  Tabs,
  Typography,
} from "@mui/material";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import dynamic from "next/dynamic";
const AttendanceCalendar = dynamic(() => import("@/components/teacher/attendance-calendar").then((mod) => mod.AttendanceCalendar));
import { StudentMaterialsTab } from "./student-materials-tab";
import { StudentPracticeTab } from "./student-practice-tab";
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
  const [manualSubtab, setManualSubtab] = useState<"syllabus" | "attendance" | "study-material" | "question-material" | "assessments" | null>(null);
  const [manualQuestionSubtab, setManualQuestionSubtab] = useState<"uploaded" | "practice" | null>(null);

  const selectedGroupType = searchParams.get("groupType");
  const selectedGroupId = searchParams.get("groupId");
  const selectedSubjectId = searchParams.get("subjectId");
  const tabParam = searchParams.get("tab");
  const materialIdParam = searchParams.get("materialId");
  const subtabParam = searchParams.get("subtab");
  const assessmentIdParam = searchParams.get("assessmentId");
  const urlSubtab =
    tabParam === "study-material" ||
    tabParam === "question-material" ||
    tabParam === "assessments" ||
    tabParam === "attendance" ||
    tabParam === "syllabus"
      ? tabParam
      : "syllabus";
  const subtab = manualSubtab ?? urlSubtab;
  const questionSubtab: "uploaded" | "practice" =
    manualQuestionSubtab ?? (subtabParam === "practice" || assessmentIdParam ? "practice" : "uploaded");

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
    params.delete("subtab");
    params.delete("assessmentId");
    setManualSubtab(null);
    setManualQuestionSubtab(null);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function clearNotificationParams(nextTab?: "syllabus" | "attendance" | "study-material" | "question-material" | "assessments"): void {
    if (nextTab) {
      setManualSubtab(nextTab);
    } else if (!manualSubtab) {
      setManualSubtab(urlSubtab);
    }
    if (!searchParams.has("materialId") && !searchParams.has("tab") && !searchParams.has("subtab") && !searchParams.has("assessmentId")) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("materialId");
    params.delete("tab");
    params.delete("subtab");
    params.delete("assessmentId");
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
                      sx={{
                        p: { xs: 2, sm: 2.5 },
                        borderRadius: "12px",
                        bgcolor: "primary.main",
                        color: "primary.contrastText",
                        boxShadow: "0 4px 14px rgba(27, 67, 112, 0.16)",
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
                            <SchoolOutlined sx={{ fontSize: 18, color: "rgba(255, 255, 255, 0.9)" }} />
                            <Typography
                              variant="overline"
                              fontWeight={700}
                              sx={{ color: "rgba(255, 255, 255, 0.8)" }}
                            >
                              CURRENTLY STUDYING IN
                            </Typography>
                          </Stack>
                          <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>
                            {enrollment.className} ({enrollment.classCode})
                          </Typography>
                          <Typography sx={{ mt: 0.25, color: "rgba(255, 255, 255, 0.86)" }}>
                            {groupLabel(enrollment.groupType, enrollment.groupName)}
                            {data.activeAcademicSession?.sessionName
                              ? ` · ${data.activeAcademicSession.sessionName}`
                              : ""}
                          </Typography>
                        </Box>
                        <Chip
                          label={`Enrollment #${enrollment.enrollmentNumber}`}
                          size="small"
                          sx={{
                            bgcolor: "rgba(255, 255, 255, 0.18)",
                            color: "primary.contrastText",
                            fontWeight: 600,
                          }}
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
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: {
                        xs: "1fr",
                        sm: "repeat(2, minmax(0, 1fr))",
                        md: "repeat(3, minmax(0, 1fr))",
                      },
                      gap: { xs: 1.5, sm: 2 },
                    }}
                  >
                    {data.subjects.map((subject) => (
                      <Paper
                        key={`${subject.groupType}-${subject.groupId}-${subject.subjectId}`}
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
                          p: { xs: 2, sm: 2.5 },
                          borderRadius: "12px",
                          bgcolor: "secondary.main",
                          color: "secondary.contrastText",
                          cursor: "pointer",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          gap: 1.5,
                          boxShadow: "0 4px 14px rgba(46, 138, 153, 0.18)",
                          transition: "background-color 150ms ease, box-shadow 150ms ease",
                          "&:hover": {
                            bgcolor: "secondary.dark",
                            boxShadow: "0 6px 18px rgba(46, 138, 153, 0.28)",
                          },
                          "&:focus-visible": {
                            outline: "2px solid",
                            outlineColor: "primary.main",
                            outlineOffset: "2px",
                          },
                        }}
                      >
                        <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                          <Box
                            sx={{
                              width: 36,
                              height: 36,
                              borderRadius: "8px",
                              bgcolor: "rgba(255, 255, 255, 0.18)",
                              color: "secondary.contrastText",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            <MenuBookOutlined fontSize="small" />
                          </Box>
                          <Chip
                            label={subject.subjectCode}
                            size="small"
                            sx={{
                              bgcolor: "rgba(255, 255, 255, 0.18)",
                              color: "secondary.contrastText",
                              fontWeight: 600,
                            }}
                          />
                        </Stack>

                        <Box>
                          <Typography variant="subtitle1" fontWeight={700}>
                            {subject.subjectName}
                          </Typography>
                          <Typography variant="body2" sx={{ mt: 0.25, color: "rgba(255, 255, 255, 0.86)" }}>
                            {groupLabel(subject.groupType, subject.groupName)}
                          </Typography>
                        </Box>

                        <Stack spacing={0.25} sx={{ pt: 0.5 }}>
                          <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.9)" }}>
                            Teacher: {formatTeacherName(subject)}
                          </Typography>
                          <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.8)" }}>
                            {formatSchedule(subject.startTime, subject.endTime)}
                          </Typography>
                        </Stack>
                      </Paper>
                    ))}
                  </Box>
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
            sx={{
              p: { xs: 2, sm: 2.5 },
              borderRadius: "12px",
              bgcolor: "primary.main",
              color: "primary.contrastText",
              boxShadow: "0 4px 14px rgba(27, 67, 112, 0.16)",
            }}
          >
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Box
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: "10px",
                  bgcolor: "rgba(255, 255, 255, 0.16)",
                  color: "primary.contrastText",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <PersonOutlined />
              </Box>
              <Box>
                <Typography
                  variant="overline"
                  fontWeight={700}
                  display="block"
                  sx={{ color: "rgba(255, 255, 255, 0.78)" }}
                >
                  SUBJECT TEACHER
                </Typography>
                <Typography variant="h6" fontWeight={700}>
                  {formatTeacherName(selectedSubject)}
                </Typography>
                {selectedSubject.teacherEmail && (
                  <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.85)" }}>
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
              variant="scrollable"
              scrollButtons="auto"
              onChange={(_, value: "syllabus" | "attendance" | "study-material" | "question-material" | "assessments") => clearNotificationParams(value)}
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
              <Tab
                id="student-assessments-tab"
                aria-controls="student-assessments-panel"
                icon={<AssignmentTurnedInOutlined fontSize="small" />}
                iconPosition="start"
                label="Assessments"
                value="assessments"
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
                  <Box
                    aria-label="Subject syllabus"
                    sx={{
                      display: "grid",
                      gridTemplateColumns: {
                        xs: "1fr",
                        sm: "repeat(2, minmax(0, 1fr))",
                        md: "repeat(3, minmax(0, 1fr))",
                      },
                      gap: { xs: 1.5, sm: 2 },
                    }}
                  >
                    {currentSyllabus.data.topics.map((topic) => {
                      const isCompleted = Boolean(topic.coveredOn);
                      const isStarted = Boolean(topic.startedOn);
                      const statusText = isCompleted ? "Completed" : isStarted ? "In progress" : "Not started";
                      return (
                        <Paper
                          key={topic.id}
                          sx={{
                            p: { xs: 2, sm: 2.5 },
                            borderRadius: "12px",
                            bgcolor: "secondary.main",
                            color: "secondary.contrastText",
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "space-between",
                            gap: 1.5,
                            boxShadow: "0 4px 14px rgba(46, 138, 153, 0.18)",
                          }}
                        >
                          <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                            <Typography variant="subtitle1" fontWeight={700}>
                              {topic.topic}
                            </Typography>
                            <Chip
                              label={statusText}
                              size="small"
                              sx={{
                                bgcolor: isCompleted
                                  ? "rgba(255, 255, 255, 0.28)"
                                  : isStarted
                                    ? "rgba(255, 255, 255, 0.2)"
                                    : "rgba(255, 255, 255, 0.12)",
                                color: "secondary.contrastText",
                                fontWeight: 600,
                                flexShrink: 0,
                              }}
                            />
                          </Stack>

                          <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.86)" }}>
                            {topic.details || "—"}
                          </Typography>

                          <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.8)" }}>
                            {isCompleted
                              ? `Started: ${topic.startedOn} · Completed: ${topic.coveredOn}`
                              : isStarted
                                ? `Started: ${topic.startedOn}`
                                : "Not started yet"}
                          </Typography>
                        </Paper>
                      );
                    })}
                  </Box>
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
              <Stack spacing={2}>
                <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                  <Button
                    variant={questionSubtab === "uploaded" ? "contained" : "outlined"}
                    startIcon={<DescriptionOutlined />}
                    onClick={() => setManualQuestionSubtab("uploaded")}
                  >
                    Uploaded
                  </Button>
                  <Button
                    variant={questionSubtab === "practice" ? "contained" : "outlined"}
                    startIcon={<QuizOutlined />}
                    onClick={() => setManualQuestionSubtab("practice")}
                  >
                    Practice Questions
                  </Button>
                </Stack>

                {questionSubtab === "uploaded" ? (
                  <StudentMaterialsTab
                    branchId={branchId}
                    groupType={selectedSubject.groupType}
                    groupId={selectedSubject.groupId}
                    subjectId={selectedSubject.subjectId}
                    materialType={1}
                    autoOpenMaterialId={materialIdParam}
                    onAutoOpened={() => clearNotificationParams()}
                  />
                ) : (
                  <StudentPracticeTab
                    key={`${branchId}:${selectedSubject.groupType}:${selectedSubject.groupId}:${selectedSubject.subjectId}`}
                    branchId={branchId}
                    groupType={selectedSubject.groupType}
                    groupId={selectedSubject.groupId}
                    subjectId={selectedSubject.subjectId}
                    autoOpenAssessmentId={assessmentIdParam}
                    onAutoOpened={() => clearNotificationParams()}
                  />
                )}
              </Stack>
            )}
          </Box>

          <Box
            role="tabpanel"
            id="student-assessments-panel"
            aria-labelledby="student-assessments-tab"
            hidden={subtab !== "assessments"}
          >
            {subtab === "assessments" && (
              <StudentPracticeTab
                key={`assessments:${branchId}:${selectedSubject.groupType}:${selectedSubject.groupId}:${selectedSubject.subjectId}`}
                branchId={branchId}
                groupType={selectedSubject.groupType}
                groupId={selectedSubject.groupId}
                subjectId={selectedSubject.subjectId}
                autoOpenAssessmentId={assessmentIdParam}
                onAutoOpened={() => clearNotificationParams()}
                mode="assessments"
              />
            )}
          </Box>
        </Stack>
      )}
    </Box>
  );
}
