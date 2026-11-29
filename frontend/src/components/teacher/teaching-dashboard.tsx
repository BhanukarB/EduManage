"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Alert, Box, Chip, Container, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from "@mui/material";
import { PanelLoading } from "@/components/common/panel-loading";
import { useActiveContextQuery } from "@/lib/active-context";
import { api, extractErrorMessage } from "@/lib/api";

interface TeachingClass {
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

function formatSchedule(startTime?: string | null, endTime?: string | null): string {
  if (!startTime || !endTime) return "Not scheduled";
  return `${startTime.slice(0, 5)} – ${endTime.slice(0, 5)}`;
}

function parseTimeToSeconds(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const parts = timeStr.split(":").map(Number);
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
  const [hours, minutes, seconds = 0] = parts;
  return hours * 3600 + minutes * 60 + seconds;
}

type ScheduleStatus = "ongoing" | "next" | "completed" | "upcoming" | "unscheduled";

interface RowScheduleState {
  status: ScheduleStatus;
  progress: number;
}

function getCurrentSecondsOfDay(): number {
  const now = new Date();
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

export function TeachingDashboard({ orgId, branchId, branchName }: { orgId: string; branchId: string; branchName: string | null }): ReactElement {
  const router = useRouter();
  const contextQuery = useActiveContextQuery();
  const [classes, setClasses] = useState<TeachingClass[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowSeconds, setNowSeconds] = useState<number>(() => getCurrentSecondsOfDay());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSeconds(getCurrentSecondsOfDay());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void api<TeachingClass[]>(`organisations/${orgId}/branches/${branchId}/my-classes`)
      .then((rows) => { if (active) setClasses(rows); })
      .catch((reason: unknown) => { if (active) setError(extractErrorMessage(reason, "Could not load your classes.")); });
    return () => { active = false; };
  }, [orgId, branchId]);

  const { sortedClasses, scheduleById } = useMemo(() => {
    if (!classes) {
      return { sortedClasses: null, scheduleById: new Map<string, RowScheduleState>() };
    }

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

    const ordered = [...classes].sort((a, b) => {
      const aStart = parseTimeToSeconds(a.startTime);
      const bStart = parseTimeToSeconds(b.startTime);
      if (aStart === null && bStart === null) return 0;
      if (aStart === null) return 1;
      if (bStart === null) return -1;
      return aStart - bStart;
    });

    return { sortedClasses: ordered, scheduleById: states };
  }, [classes, nowSeconds]);

  function studentsHref(row: TeachingClass): string {
    const groupSegment = row.groupType === "section" ? "sections" : "batches";
    const params = new URLSearchParams(contextQuery);
    params.set("subjectId", row.subjectId);
    return `/classes/${encodeURIComponent(row.classId)}/${groupSegment}/${encodeURIComponent(row.groupId)}/students?${params}`;
  }

  return (
    <Box component="main" sx={{ py: 4 }}>
      <Container maxWidth="lg">
        <Typography variant="h4" component="h1" fontWeight={700}>Classes</Typography>
        {branchName && <Typography color="text.secondary" sx={{ mb: 3 }}>{branchName}</Typography>}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Paper variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
          <Box sx={{ px: 3, py: 2, borderBottom: "1px solid", borderColor: "divider" }}>
            <Typography variant="h6">Assigned classes</Typography>
          </Box>
          {sortedClasses === null && !error ? (
            <PanelLoading padding={6} />
          ) : sortedClasses && sortedClasses.length > 0 ? (
            <TableContainer>
              <Table className="mobile-records" aria-label="Assigned classes">
                <TableHead>
                  <TableRow>
                    <TableCell>Class</TableCell>
                    <TableCell>Section / Batch</TableCell>
                    <TableCell>Subject</TableCell>
                    <TableCell>Schedule</TableCell>
                    <TableCell>Session</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sortedClasses.map((row) => {
                    const href = studentsHref(row);
                    const groupLabel = row.groupType === "section"
                      ? `Section ${row.groupName}`
                      : `${row.groupName}${row.groupCode ? ` (${row.groupCode})` : ""}`;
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
                        onClick={() => router.push(href)}
                        sx={{
                          cursor: "pointer",
                          ...(isOngoing && {
                            background: `linear-gradient(90deg, rgba(46, 125, 50, 0.22) ${pct}%, rgba(46, 125, 50, 0.06) ${pct}%)`,
                            "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "success.main" },
                            animation: "ongoingRowPulse 2s ease-in-out infinite",
                            "@keyframes ongoingRowPulse": {
                              "0%, 100%": {
                                boxShadow: "inset 0 0 0 1px rgba(46, 125, 50, 0.35)",
                              },
                              "50%": {
                                boxShadow: "inset 0 0 16px rgba(46, 125, 50, 0.35)",
                              },
                            },
                          }),
                          ...(isCompleted && {
                            backgroundColor: "rgba(46, 125, 50, 0.10)",
                            "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "success.light" },
                          }),
                          ...(isNext && {
                            backgroundColor: "rgba(237, 108, 2, 0.12)",
                            "& td:first-of-type": { borderLeft: "4px solid", borderLeftColor: "warning.main" },
                          }),
                        }}
                      >
                        <TableCell>
                          <Typography variant="body2" fontWeight={600}>{row.className}</Typography>
                          <Typography variant="caption" color="text.secondary">{row.classCode}</Typography>
                        </TableCell>
                        <TableCell data-label="Section / Batch">
                          <Chip
                            component={Link}
                            href={href}
                            clickable
                            size="small"
                            variant="outlined"
                            label={groupLabel}
                            onClick={(event) => event.stopPropagation()}
                          />
                        </TableCell>
                        <TableCell data-label="Subject">
                          <Box>
                            <Typography variant="body2" fontWeight={500}>{row.subjectName}</Typography>
                            <Typography variant="caption" color="text.secondary">{row.subjectCode}</Typography>
                          </Box>
                        </TableCell>
                        <TableCell data-label="Schedule">
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <Typography variant="body2" fontWeight={isOngoing || isNext ? 600 : 400}>
                              {formatSchedule(row.startTime, row.endTime)}
                            </Typography>
                            {isOngoing && <Chip label="Ongoing" color="success" size="small" />}
                            {isNext && <Chip label="Next" color="warning" size="small" />}
                          </Stack>
                        </TableCell>
                        <TableCell data-label="Session">{row.sessionName}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Typography color="text.secondary" sx={{ py: 5, textAlign: "center" }}>
              No teaching duties are assigned in this branch.
            </Typography>
          )}
        </Paper>
      </Container>
    </Box>
  );
}
