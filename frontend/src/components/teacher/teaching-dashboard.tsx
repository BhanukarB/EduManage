"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import ChecklistOutlined from "@mui/icons-material/ChecklistOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import { PanelLoading } from "@/components/common/panel-loading";
import { useActiveContextQuery } from "@/lib/active-context";
import { formatSchedule } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";

export interface TeachingClass {
  id: string;
  classId: string;
  className: string;
  classCode: string;
  groupType: "section" | "batch";
  groupId: string;
  groupName: string;
  groupCode?: string | null;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  academicSessionId: string;
  sessionName: string;
  startTime?: string | null;
  endTime?: string | null;
}

type ScheduleStatus = "ongoing" | "next" | "completed" | "upcoming" | "unscheduled";

interface RowScheduleState {
  status: ScheduleStatus;
  progress: number;
}

type TeacherTaskTarget = {
  tab: "attendance" | "study-material" | "question-material" | "assessments" | "syllabus";
  action?: "upload" | "generate" | "create";
  title: string;
};

const LAST_CLASS_STORAGE_PREFIX = "cm_teacher_last_class_";

function parseTimeToSeconds(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const parts = timeStr.split(":").map(Number);
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
  const [hours, minutes, seconds = 0] = parts;
  return hours * 3600 + minutes * 60 + seconds;
}

function getCurrentSecondsOfDay(): number {
  const now = new Date();
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

function formatGroupLabel(row: TeachingClass): string {
  return row.groupType === "section"
    ? `Section ${row.groupName}`
    : `${row.groupName}${row.groupCode ? ` (${row.groupCode})` : ""}`;
}

export function TeachingDashboard({
  branchId,
  branchName,
  mode = "classes",
}: {
  orgId?: string;
  branchId: string;
  branchName: string | null;
  mode?: "home" | "classes";
}): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contextQuery = useActiveContextQuery();
  const { data: classes, error } = useApi<TeachingClass[]>(
    `organisations/branches/${branchId}/my-classes`,
    { fallbackError: "Could not load your classes." },
  );
  const [nowSeconds, setNowSeconds] = useState<number>(() => getCurrentSecondsOfDay());
  const [pendingTask, setPendingTask] = useState<TeacherTaskTarget | null>(null);
  const [dismissedUrlTask, setDismissedUrlTask] = useState<string | null>(null);
  const [lastClassId, setLastClassId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(`${LAST_CLASS_STORAGE_PREFIX}${branchId}`);
    } catch {
      return null;
    }
  });

  const hasScheduledClasses = useMemo(
    () => Boolean(classes?.some((row) => row.startTime && row.endTime)),
    [classes],
  );

  useEffect(() => {
    if (!hasScheduledClasses) return;
    const timer = window.setInterval(() => {
      setNowSeconds(getCurrentSecondsOfDay());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [hasScheduledClasses]);

  const sortedClasses = useMemo(() => {
    if (!classes) return null;
    return [...classes].sort((a, b) => {
      const aStart = parseTimeToSeconds(a.startTime);
      const bStart = parseTimeToSeconds(b.startTime);
      if (aStart === null && bStart === null) return 0;
      if (aStart === null) return 1;
      if (bStart === null) return -1;
      return aStart - bStart;
    });
  }, [classes]);

  const urlTaskParam = searchParams.get("task");
  const urlActionParam = searchParams.get("action");
  const urlTaskTarget: TeacherTaskTarget | null = useMemo(() => {
    if (urlTaskParam === "attendance") return { tab: "attendance", title: "Take Attendance" };
    if (urlTaskParam === "study-material") return { tab: "study-material", action: urlActionParam === "upload" ? "upload" : undefined, title: "Share Study Notes" };
    if (urlTaskParam === "question-material") return { tab: "question-material", action: urlActionParam === "generate" ? "generate" : undefined, title: "Generate Questions with AI" };
    if (urlTaskParam === "assessments") return { tab: "assessments", action: urlActionParam === "create" ? "create" : undefined, title: "Create a Test" };
    if (urlTaskParam === "syllabus") return { tab: "syllabus", title: "Update Syllabus" };
    return null;
  }, [urlTaskParam, urlActionParam]);

  const urlTaskKey = urlTaskTarget ? `${urlTaskTarget.tab}:${urlTaskTarget.action ?? ""}` : null;

  useEffect(() => {
    if (!urlTaskTarget || !sortedClasses || sortedClasses.length !== 1) return;
    const target = sortedClasses[0];
    const groupSegment = target.groupType === "section" ? "sections" : "batches";
    const params = new URLSearchParams(contextQuery);
    params.set("subjectId", target.subjectId);
    params.set("tab", urlTaskTarget.tab);
    if (urlTaskTarget.action) params.set("action", urlTaskTarget.action);
    router.replace(`/classes/${encodeURIComponent(target.classId)}/${groupSegment}/${encodeURIComponent(target.groupId)}/students?${params}`);
  }, [contextQuery, router, sortedClasses, urlTaskTarget]);

  const activePendingTask = pendingTask
    ?? (sortedClasses && sortedClasses.length > 1 && urlTaskTarget && dismissedUrlTask !== urlTaskKey ? urlTaskTarget : null);

  const scheduleById = useMemo(() => {
    if (!classes) return new Map<string, RowScheduleState>();

    let nextStartSec: number | null = null;
    for (const row of classes) {
      const startSec = parseTimeToSeconds(row.startTime);
      const endSec = parseTimeToSeconds(row.endTime);
      if (startSec !== null && endSec !== null && endSec > startSec && startSec > nowSeconds) {
        if (nextStartSec === null || startSec < nextStartSec) {
          nextStartSec = startSec;
        }
      }
    }

    const states = new Map<string, RowScheduleState>();
    for (const row of classes) {
      const startSec = parseTimeToSeconds(row.startTime);
      const endSec = parseTimeToSeconds(row.endTime);
      if (startSec === null || endSec === null || endSec <= startSec) {
        states.set(row.id, { status: "unscheduled", progress: 0 });
      } else if (nowSeconds >= startSec && nowSeconds < endSec) {
        const progress = Math.min(100, Math.max(0, ((nowSeconds - startSec) / (endSec - startSec)) * 100));
        states.set(row.id, { status: "ongoing", progress });
      } else if (nowSeconds >= endSec) {
        states.set(row.id, { status: "completed", progress: 100 });
      } else if (nextStartSec !== null && startSec === nextStartSec) {
        states.set(row.id, { status: "next", progress: 0 });
      } else {
        states.set(row.id, { status: "upcoming", progress: 0 });
      }
    }

    return states;
  }, [classes, nowSeconds]);

  const spotlightClass = useMemo(() => {
    if (!sortedClasses || sortedClasses.length === 0) return null;
    return (
      sortedClasses.find((row) => scheduleById.get(row.id)?.status === "ongoing") ??
      sortedClasses.find((row) => scheduleById.get(row.id)?.status === "next") ??
      null
    );
  }, [sortedClasses, scheduleById]);

  function rememberClass(row: TeachingClass): void {
    setLastClassId(row.id);
    try {
      window.localStorage.setItem(`${LAST_CLASS_STORAGE_PREFIX}${branchId}`, row.id);
    } catch {
      // Ignore storage quota errors.
    }
  }

  function classHref(
    row: TeachingClass,
    tab: TeacherTaskTarget["tab"] = "attendance",
    action?: TeacherTaskTarget["action"],
  ): string {
    const groupSegment = row.groupType === "section" ? "sections" : "batches";
    const params = new URLSearchParams(contextQuery);
    params.set("subjectId", row.subjectId);
    params.set("tab", tab);
    if (action) params.set("action", action);
    return `/classes/${encodeURIComponent(row.classId)}/${groupSegment}/${encodeURIComponent(row.groupId)}/students?${params}`;
  }

  function openClassWithTask(row: TeachingClass, task: TeacherTaskTarget): void {
    rememberClass(row);
    setPendingTask(null);
    router.push(classHref(row, task.tab, task.action));
  }

  function handleShortcut(task: TeacherTaskTarget): void {
    if (!sortedClasses || sortedClasses.length === 0) return;
    if (sortedClasses.length === 1) {
      openClassWithTask(sortedClasses[0], task);
      return;
    }
    setPendingTask(task);
  }

  const shortcuts: {
    label: string;
    subtitle: string;
    icon: ReactElement;
    color: "primary" | "secondary" | "success" | "warning";
    onClick: () => void;
    href?: string;
    disabled?: boolean;
  }[] = [
    {
      label: "Take Attendance",
      subtitle: "Mark who is present today",
      icon: <ChecklistOutlined />,
      color: "success",
      disabled: !sortedClasses || sortedClasses.length === 0,
      onClick: () =>
        handleShortcut({ tab: "attendance", title: "Take Attendance" }),
    },
    {
      label: "My Classes",
      subtitle: "View all classes & schedule",
      icon: <SchoolOutlined />,
      color: "primary",
      href: `/classes${contextQuery}`,
      onClick: () => router.push(`/classes${contextQuery}`),
    },
    {
      label: "Share Study Notes",
      subtitle: "Upload notes for students",
      icon: <DescriptionOutlined />,
      color: "secondary",
      disabled: !sortedClasses || sortedClasses.length === 0,
      onClick: () =>
        handleShortcut({ tab: "study-material", action: "upload", title: "Share Study Notes" }),
    },
    {
      label: "Generate Questions with AI",
      subtitle: "Create questions from your notes",
      icon: <AutoAwesomeOutlined />,
      color: "primary",
      disabled: !sortedClasses || sortedClasses.length === 0,
      onClick: () =>
        handleShortcut({ tab: "question-material", action: "generate", title: "Generate Questions with AI" }),
    },
    {
      label: "Create a Test",
      subtitle: "Set a quiz, homework or test",
      icon: <AssignmentTurnedInOutlined />,
      color: "warning",
      disabled: !sortedClasses || sortedClasses.length === 0,
      onClick: () =>
        handleShortcut({ tab: "assessments", action: "create", title: "Create a Test" }),
    },
    {
      label: "Update Syllabus",
      subtitle: "Track topics covered in class",
      icon: <MenuBookOutlined />,
      color: "secondary",
      disabled: !sortedClasses || sortedClasses.length === 0,
      onClick: () =>
        handleShortcut({ tab: "syllabus", title: "Update Syllabus" }),
    },
  ];

  const classesListSection = (
    <Paper variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 2, borderBottom: "1px solid", borderColor: "divider" }}>
        <Typography variant="h6" fontWeight={700}>
          {mode === "home" ? "Today's Classes" : "My Classes"}
        </Typography>
      </Box>
      {sortedClasses === null && !error ? (
        <PanelLoading padding={6} />
      ) : sortedClasses && sortedClasses.length > 0 ? (
        <>
          {/* Mobile & small tablet card list */}
          <Stack spacing={1.5} sx={{ p: 2, display: { xs: "flex", md: "none" } }}>
            {sortedClasses.map((row) => {
              const schedule = scheduleById.get(row.id) ?? { status: "unscheduled", progress: 0 };
              const isOngoing = schedule.status === "ongoing";
              const isNext = schedule.status === "next";
              return (
                <Paper
                  key={row.id}
                  variant="outlined"
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    borderLeft: "4px solid",
                    borderLeftColor: isOngoing ? "success.main" : isNext ? "warning.main" : "primary.main",
                  }}
                >
                  <Stack spacing={1.25}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                      <Box>
                        <Typography variant="subtitle1" fontWeight={700}>
                          {row.subjectName}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {row.className} · {formatGroupLabel(row)}
                        </Typography>
                      </Box>
                      {isOngoing && <Chip label="Happening now" color="success" size="small" />}
                      {isNext && <Chip label="Up next" color="warning" size="small" />}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      {formatSchedule(row.startTime, row.endTime, "Not scheduled")}
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<ChecklistOutlined />}
                        onClick={() => openClassWithTask(row, { tab: "attendance", title: "Take Attendance" })}
                        fullWidth
                      >
                        Attendance
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        endIcon={<ArrowForwardOutlined />}
                        onClick={() => openClassWithTask(row, { tab: "study-material", title: "Open Class" })}
                        fullWidth
                      >
                        Open
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              );
            })}
          </Stack>

          {/* Desktop table */}
          <TableContainer sx={{ display: { xs: "none", md: "block" } }}>
            <Table aria-label="My Classes">
              <TableHead>
                <TableRow>
                  <TableCell>Class</TableCell>
                  <TableCell>Section / Batch</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell>Schedule</TableCell>
                  <TableCell align="right">Quick Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {sortedClasses.map((row) => {
                  const groupLabel = formatGroupLabel(row);
                  const schedule = scheduleById.get(row.id) ?? { status: "unscheduled", progress: 0 };
                  const isOngoing = schedule.status === "ongoing";
                  const isNext = schedule.status === "next";
                  const isCompleted = schedule.status === "completed";
                  const pct = Math.round(schedule.progress);

                  return (
                    <TableRow
                      key={row.id}
                      hover
                      data-schedule-status={schedule.status}
                      onClick={() => openClassWithTask(row, { tab: "attendance", title: "Take Attendance" })}
                      sx={{
                        cursor: "pointer",
                        ...(isOngoing && {
                          background: `linear-gradient(90deg, rgba(46, 125, 50, 0.16) ${pct}%, rgba(46, 125, 50, 0.04) ${pct}%)`,
                          "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "success.main" },
                        }),
                        ...(isCompleted && {
                          backgroundColor: "rgba(46, 125, 50, 0.06)",
                          "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "success.light" },
                        }),
                        ...(isNext && {
                          backgroundColor: "rgba(237, 108, 2, 0.09)",
                          "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "warning.main" },
                        }),
                      }}
                    >
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>{row.className}</Typography>
                        <Typography variant="caption" color="text.secondary">{row.classCode}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" variant="outlined" label={groupLabel} />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={500}>{row.subjectName}</Typography>
                        <Typography variant="caption" color="text.secondary">{row.subjectCode}</Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                          <Typography variant="body2" fontWeight={isOngoing || isNext ? 600 : 400}>
                            {formatSchedule(row.startTime, row.endTime, "Not scheduled")}
                          </Typography>
                          {isOngoing && <Chip label="Happening now" color="success" size="small" />}
                          {isNext && <Chip label="Up next" color="warning" size="small" />}
                        </Stack>
                      </TableCell>
                      <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Button
                            size="small"
                            variant="contained"
                            startIcon={<ChecklistOutlined />}
                            onClick={() => openClassWithTask(row, { tab: "attendance", title: "Take Attendance" })}
                          >
                            Attendance
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => openClassWithTask(row, { tab: "study-material", title: "Open Class" })}
                          >
                            Open
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      ) : (
        <Typography color="text.secondary" sx={{ py: 5, textAlign: "center" }}>
          No classes are assigned to you in this branch yet.
        </Typography>
      )}
    </Paper>
  );

  return (
    <Box component="main" sx={{ py: { xs: 2.5, md: 4 } }}>
      <Container maxWidth="lg">
        <Stack spacing={3}>
          <Box>
            <Typography variant="h4" component="h1" fontWeight={700}>
              {mode === "home" ? "Home" : "My Classes"}
            </Typography>
            {branchName && (
              <Typography color="text.secondary" sx={{ mt: 0.5 }}>
                {branchName}
              </Typography>
            )}
          </Box>

          {error && <Alert severity="error">{error}</Alert>}

          {mode === "home" && spotlightClass && (
            <Paper
              sx={{
                p: { xs: 2, sm: 2.5 },
                borderRadius: "12px",
                bgcolor: "primary.main",
                color: "primary.contrastText",
                boxShadow: "0 4px 16px rgba(27, 67, 112, 0.18)",
              }}
            >
              <Stack
                direction={{ xs: "column", md: "row" }}
                spacing={2}
                alignItems={{ xs: "flex-start", md: "center" }}
                justifyContent="space-between"
              >
                <Box>
                  <Chip
                    size="small"
                    label={
                      scheduleById.get(spotlightClass.id)?.status === "ongoing"
                        ? "Happening now"
                        : "Up next"
                    }
                    sx={{
                      mb: 1,
                      bgcolor: "rgba(255, 255, 255, 0.2)",
                      color: "primary.contrastText",
                      fontWeight: 700,
                    }}
                  />
                  <Typography variant="h5" fontWeight={700}>
                    {spotlightClass.subjectName} — {spotlightClass.className} ({formatGroupLabel(spotlightClass)})
                  </Typography>
                  <Typography variant="body2" sx={{ mt: 0.5, color: "rgba(255, 255, 255, 0.88)" }}>
                    {formatSchedule(spotlightClass.startTime, spotlightClass.endTime, "Scheduled today")}
                  </Typography>
                </Box>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ width: { xs: "100%", md: "auto" } }}>
                  <Button
                    variant="contained"
                    color="secondary"
                    size="large"
                    startIcon={<ChecklistOutlined />}
                    onClick={() => openClassWithTask(spotlightClass, { tab: "attendance", title: "Take Attendance" })}
                  >
                    Take Attendance
                  </Button>
                  <Button
                    variant="outlined"
                    size="large"
                    endIcon={<ArrowForwardOutlined />}
                    onClick={() => openClassWithTask(spotlightClass, { tab: "study-material", title: "Open Class" })}
                    sx={{
                      color: "primary.contrastText",
                      borderColor: "rgba(255, 255, 255, 0.45)",
                      "&:hover": { borderColor: "common.white", bgcolor: "rgba(255, 255, 255, 0.08)" },
                    }}
                  >
                    Open Class
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          )}

          {mode === "home" && (
            <Box>
              <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>
                Quick Actions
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
                      <ArrowForwardOutlined fontSize="small" color="action" />
                    </Stack>
                  );

                  return (
                    <Paper
                      key={item.label}
                      variant="outlined"
                      sx={{
                        borderRadius: "12px",
                        overflow: "hidden",
                        opacity: item.disabled ? 0.55 : 1,
                      }}
                    >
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
                          disabled={item.disabled}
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
          )}

          {classesListSection}
        </Stack>
      </Container>

      <Dialog
        open={Boolean(activePendingTask)}
        onClose={() => {
          setPendingTask(null);
          if (urlTaskKey) setDismissedUrlTask(urlTaskKey);
        }}
        fullWidth
        maxWidth="sm"
        aria-labelledby="choose-class-dialog-title"
      >
        <DialogTitle id="choose-class-dialog-title">
          {activePendingTask ? `${activePendingTask.title} — Choose a class` : "Choose a class"}
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <List disablePadding>
            {(sortedClasses ?? []).map((row) => {
              const status = scheduleById.get(row.id)?.status;
              const isRecent = lastClassId === row.id;
              return (
                <ListItemButton
                  key={row.id}
                  divider
                  onClick={() => activePendingTask && openClassWithTask(row, activePendingTask)}
                  sx={{ py: 1.5, px: 2.5 }}
                >
                  <ListItemText
                    primary={
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography variant="subtitle1" fontWeight={600}>
                          {row.subjectName} — {row.className}
                        </Typography>
                        {status === "ongoing" && <Chip size="small" color="success" label="Happening now" />}
                        {status === "next" && <Chip size="small" color="warning" label="Up next" />}
                        {isRecent && status !== "ongoing" && status !== "next" && (
                          <Chip size="small" variant="outlined" label="Last opened" />
                        )}
                      </Stack>
                    }
                    secondary={`${formatGroupLabel(row)} · ${formatSchedule(row.startTime, row.endTime, "Not scheduled")}`}
                  />
                  <ArrowForwardOutlined fontSize="small" color="action" />
                </ListItemButton>
              );
            })}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => {
            setPendingTask(null);
            if (urlTaskKey) setDismissedUrlTask(urlTaskKey);
          }}>Cancel</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
