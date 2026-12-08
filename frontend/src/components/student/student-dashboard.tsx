"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import ChevronRightOutlined from "@mui/icons-material/ChevronRightOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import QuizOutlined from "@mui/icons-material/QuizOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { formatPersonName, formatSchedule, orgTypeLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type {
  StudentClassesResponse,
  StudentDashboard as StudentDashboardData,
  StudentSubject,
} from "@/types/domain";

function formatAddress(address?: Record<string, unknown> | null): string {
  if (!address) return "Not provided";
  const parts = Object.values(address)
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "Not provided";
}

function formatSessionDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function buildMyClassesHref(
  searchParams: ReturnType<typeof useSearchParams>,
  orgId: string,
  branchId: string,
  extra?: { subject?: StudentSubject; tab?: string; subtab?: string },
): string {
  const params = new URLSearchParams();
  const role = searchParams.get("role");
  if (role) params.set("role", role);
  params.set("org", searchParams.get("org") || orgId);
  params.set("branch", searchParams.get("branch") || branchId);
  if (extra?.subject) {
    params.set("groupType", extra.subject.groupType);
    params.set("groupId", extra.subject.groupId);
    params.set("subjectId", extra.subject.subjectId);
  }
  if (extra?.tab) params.set("tab", extra.tab);
  if (extra?.subtab) params.set("subtab", extra.subtab);
  return `/my-classes?${params.toString()}`;
}

interface StudentShortcutTarget {
  title: string;
  tab: "study-material" | "question-material" | "assessments" | "attendance";
  subtab?: string;
}

export function StudentDashboard({
  orgId,
  branchId,
  branchName,
}: {
  orgId: string;
  branchId: string;
  branchName: string | null;
}): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [schoolDetailsExpanded, setSchoolDetailsExpanded] = useState(false);
  const [pendingShortcut, setPendingShortcut] = useState<StudentShortcutTarget | null>(null);

  const { data, error } = useApi<StudentDashboardData>(
    `organisations/branches/${branchId}/student-dashboard`,
    { fallbackError: "Could not load your home screen." },
  );
  const { data: classesData, error: classesError } = useApi<StudentClassesResponse>(
    `organisations/branches/${branchId}/student-classes`,
    { fallbackError: "Could not load your subjects." },
  );

  const myClassesHref = buildMyClassesHref(searchParams, orgId, branchId);
  const subjects = classesData?.subjects ?? [];
  const subtitle = data
    ? `${data.organisation.name} · ${data.branch.branchName}`
    : branchName ?? "Your learning space";

  function openSubjectShortcut(target: StudentShortcutTarget): void {
    if (subjects.length === 1) {
      router.push(
        buildMyClassesHref(searchParams, orgId, branchId, {
          subject: subjects[0],
          tab: target.tab,
          subtab: target.subtab,
        }),
      );
      return;
    }
    if (subjects.length === 0) {
      router.push(myClassesHref);
      return;
    }
    setPendingShortcut(target);
  }

  const shortcuts: {
    label: string;
    subtitle: string;
    icon: ReactElement;
    color: "primary" | "secondary" | "success" | "warning";
    href?: string;
    onClick?: () => void;
  }[] = [
    {
      label: "My Subjects",
      subtitle: "View all your subjects & syllabus",
      icon: <SchoolOutlined />,
      color: "primary",
      href: myClassesHref,
    },
    {
      label: "Study Notes",
      subtitle: "Read notes shared by teachers",
      icon: <DescriptionOutlined />,
      color: "secondary",
      onClick: () => openSubjectShortcut({ title: "Study Notes", tab: "study-material" }),
    },
    {
      label: "Practice Questions",
      subtitle: "Practice and check answers",
      icon: <QuizOutlined />,
      color: "primary",
      onClick: () =>
        openSubjectShortcut({
          title: "Practice Questions",
          tab: "question-material",
          subtab: "practice",
        }),
    },
    {
      label: "My Tests",
      subtitle: "Take tests & view your scores",
      icon: <AssignmentTurnedInOutlined />,
      color: "warning",
      onClick: () => openSubjectShortcut({ title: "My Tests", tab: "assessments" }),
    },
    {
      label: "Attendance and Results",
      subtitle: "Check attendance & test scores",
      icon: <CalendarMonthOutlined />,
      color: "success",
      onClick: () => openSubjectShortcut({ title: "Attendance and Results", tab: "attendance" }),
    },
  ];

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1160, mx: "auto", p: { xs: 2, sm: 3, md: 4 } }}>
      <PageHeader title="Home" subtitle={subtitle} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!data && !error && <PanelLoading padding={10} />}
      {data && (
        <Stack spacing={{ xs: 3, md: 3.5 }}>
          {/* Quick Learning Shortcuts */}
          <Box>
            <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>
              What would you like to do?
            </Typography>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: {
                  xs: "1fr",
                  sm: "repeat(2, minmax(0, 1fr))",
                  md: "repeat(3, minmax(0, 1fr))",
                },
                gap: 1.5,
              }}
            >
              {shortcuts.map((item) => {
                const content = (
                  <Stack direction="row" spacing={1.75} alignItems="center" sx={{ width: "100%" }}>
                    <Box
                      sx={{
                        width: 44,
                        height: 44,
                        borderRadius: "10px",
                        bgcolor: `${item.color}.main`,
                        color: `${item.color}.contrastText`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {item.icon}
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="subtitle1" fontWeight={700} noWrap>
                        {item.label}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap display="block">
                        {item.subtitle}
                      </Typography>
                    </Box>
                    <ChevronRightOutlined fontSize="small" color="action" />
                  </Stack>
                );

                return (
                  <Paper key={item.label} variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
                    {item.href ? (
                      <ButtonBase
                        component={Link}
                        href={item.href}
                        sx={{
                          width: "100%",
                          p: 2,
                          textAlign: "left",
                          justifyContent: "flex-start",
                          "&:hover": { bgcolor: "action.hover" },
                        }}
                      >
                        {content}
                      </ButtonBase>
                    ) : (
                      <ButtonBase
                        onClick={item.onClick}
                        sx={{
                          width: "100%",
                          p: 2,
                          textAlign: "left",
                          justifyContent: "flex-start",
                          "&:hover": { bgcolor: "action.hover" },
                        }}
                      >
                        {content}
                      </ButtonBase>
                    )}
                  </Paper>
                );
              })}
            </Box>
          </Box>

          {/* My Subjects */}
          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
              <Typography variant="h6" fontWeight={700}>
                My Subjects
              </Typography>
              <Typography
                component={Link}
                href={myClassesHref}
                variant="body2"
                fontWeight={600}
                color="primary.main"
                sx={{ textDecoration: "none", "&:hover": { textDecoration: "underline" } }}
              >
                View all
              </Typography>
            </Stack>

            {classesError && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                {classesError}
              </Alert>
            )}

            {!classesData && !classesError ? (
              <PanelLoading padding={5} />
            ) : subjects.length > 0 ? (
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
                {subjects.map((subject) => {
                  const teacherName = formatPersonName(
                    { firstName: subject.teacherFirstName, lastName: subject.teacherLastName },
                    "Teacher not assigned",
                  );
                  const href = buildMyClassesHref(searchParams, orgId, branchId, { subject });
                  return (
                    <Paper
                      key={`${subject.groupType}:${subject.groupId}:${subject.subjectId}`}
                      component={Link}
                      href={href}
                      variant="outlined"
                      sx={{
                        p: 2,
                        borderRadius: "12px",
                        borderLeft: "4px solid",
                        borderLeftColor: "primary.main",
                        textDecoration: "none",
                        color: "text.primary",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: 1.25,
                        transition: "box-shadow 150ms ease, background-color 150ms ease",
                        "&:hover": {
                          bgcolor: "action.hover",
                          boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
                        },
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle1" fontWeight={700} noWrap>
                            {subject.subjectName}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" noWrap>
                            {subject.className} · {subject.groupType === "sections" ? "Section" : "Batch"} {subject.groupName}
                          </Typography>
                        </Box>
                        <MenuBookOutlined fontSize="small" color="primary" />
                      </Stack>
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography variant="caption" color="text.secondary" noWrap>
                          {teacherName}
                          {subject.startTime ? ` · ${formatSchedule(subject.startTime, subject.endTime)}` : ""}
                        </Typography>
                        <ChevronRightOutlined fontSize="small" color="action" />
                      </Stack>
                    </Paper>
                  );
                })}
              </Box>
            ) : (
              <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: "12px" }}>
                <Typography color="text.secondary">
                  No subjects are assigned for the current academic year yet.
                </Typography>
              </Paper>
            )}
          </Box>

          {/* Less prominent School & Academic Year details */}
          <Paper variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
            <ButtonBase
              onClick={() => setSchoolDetailsExpanded((prev) => !prev)}
              aria-expanded={schoolDetailsExpanded}
              sx={{
                width: "100%",
                p: 2,
                textAlign: "left",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 2,
              }}
            >
              <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                <Avatar
                  src={data.organisation.logoUrl ?? undefined}
                  alt={data.organisation.name}
                  variant="rounded"
                  sx={{ width: 36, height: 36, bgcolor: "primary.main", color: "primary.contrastText" }}
                >
                  <ApartmentOutlined fontSize="small" />
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" fontWeight={700} noWrap>
                    School & Academic Year Details
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap display="block">
                    {data.organisation.name} · {data.branch.branchName}
                    {data.activeAcademicSession?.sessionName ? ` · ${data.activeAcademicSession.sessionName}` : ""}
                  </Typography>
                </Box>
              </Stack>
              <ExpandMoreOutlined
                fontSize="small"
                sx={{
                  transform: schoolDetailsExpanded ? "rotate(180deg)" : "rotate(0deg)",
                  transition: "transform 200ms ease",
                }}
              />
            </ButtonBase>

            <Collapse in={schoolDetailsExpanded} timeout="auto" unmountOnExit>
              <Divider />
              <Box sx={{ p: 2, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    School / Organisation
                  </Typography>
                  <Typography variant="body2" fontWeight={600}>
                    {data.organisation.name} ({orgTypeLabel(data.organisation.type)})
                  </Typography>
                  {data.orgPageStub && (
                    <Typography
                      component={Link}
                      href={`/${data.orgPageStub}`}
                      variant="caption"
                      color="primary.main"
                      sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, mt: 0.5, textDecoration: "none" }}
                    >
                      Visit school page <OpenInNewOutlined sx={{ fontSize: 13 }} />
                    </Typography>
                  )}
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Academic Year
                  </Typography>
                  <Typography variant="body2" fontWeight={600}>
                    {data.activeAcademicSession?.sessionName || "Not set"}
                  </Typography>
                  {data.activeAcademicSession && (
                    <Typography variant="caption" color="text.secondary">
                      {formatSessionDate(data.activeAcademicSession.startDate)} – {formatSessionDate(data.activeAcademicSession.endDate)}
                    </Typography>
                  )}
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Branch ({data.branch.branchCode})
                  </Typography>
                  <Typography variant="body2">{data.branch.emailId}</Typography>
                  {data.branch.phoneNumber && (
                    <Typography variant="body2" color="text.secondary">{data.branch.phoneNumber}</Typography>
                  )}
                  <Typography variant="caption" color="text.secondary">
                    {formatAddress(data.branch.address)}
                  </Typography>
                </Box>
                {classesData && classesData.enrollments.length > 0 && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Enrolment
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                      {classesData.enrollments.map((enrollment) => (
                        <Chip
                          key={enrollment.orgStudentId}
                          size="small"
                          variant="outlined"
                          label={`${enrollment.className} (${enrollment.groupName}) · #${enrollment.enrollmentNumber}`}
                        />
                      ))}
                    </Stack>
                  </Box>
                )}
              </Box>
            </Collapse>
          </Paper>
        </Stack>
      )}

      <Dialog
        open={Boolean(pendingShortcut)}
        onClose={() => setPendingShortcut(null)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="choose-subject-dialog-title"
      >
        <DialogTitle id="choose-subject-dialog-title">
          {pendingShortcut ? `${pendingShortcut.title} — Choose a subject` : "Choose a subject"}
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <List disablePadding>
            {subjects.map((subject) => (
              <ListItemButton
                key={`${subject.groupType}:${subject.groupId}:${subject.subjectId}`}
                divider
                onClick={() => {
                  if (!pendingShortcut) return;
                  const href = buildMyClassesHref(searchParams, orgId, branchId, {
                    subject,
                    tab: pendingShortcut.tab,
                    subtab: pendingShortcut.subtab,
                  });
                  setPendingShortcut(null);
                  router.push(href);
                }}
                sx={{ py: 1.5, px: 2.5 }}
              >
                <ListItemText
                  primary={<Typography fontWeight={600}>{subject.subjectName}</Typography>}
                  secondary={`${subject.className} · ${subject.groupType === "sections" ? "Section" : "Batch"} ${subject.groupName}`}
                />
                <ArrowForwardOutlined fontSize="small" color="action" />
              </ListItemButton>
            ))}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingShortcut(null)}>Cancel</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
