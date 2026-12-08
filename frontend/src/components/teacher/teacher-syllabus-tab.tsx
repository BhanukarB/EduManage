"use client";

import { useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";

interface TeacherSyllabusTopic {
  id: string;
  syllabusId: string;
  topic: string;
  details: string | null;
  progressId: string | null;
  studyMaterial: string | null;
  startedOn: string | null;
  coveredOn: string | null;
  teacherUserId: string | null;
}

interface TeacherSyllabusResponse {
  syllabusId: string | null;
  classId: string;
  subjectId: string;
  academicSessionId: string;
  topics: TeacherSyllabusTopic[];
}

export function TeacherSyllabusTab({
  branchId,
  classId,
  groupType,
  groupId,
  subjectId,
  subjects,
  onSubjectChange,
}: {
  orgId?: string;
  branchId: string;
  classId: string;
  groupType: "sections" | "batches";
  groupId: string;
  subjectId: string | null;
  subjects?: { subjectId: string; subjectName: string }[];
  onSubjectChange?: (nextSubjectId: string) => void;
}): ReactElement {
  const activeSubjectId = subjectId ?? subjects?.[0]?.subjectId ?? null;
  const syllabusPath = activeSubjectId
    ? `organisations/branches/${branchId}/classes/${classId}/${groupType}/${groupId}/syllabus?${new URLSearchParams({ subjectId: activeSubjectId })}`
    : null;
  const { data: syllabus, setData: setSyllabus, loading, error: loadError } = useApi<TeacherSyllabusResponse>(
    syllabusPath,
    { fallbackError: "Could not load syllabus." },
  );
  const [busyTopicId, setBusyTopicId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const error = actionError ?? loadError;

  const updateTopicProgress = async (topicId: string, action: "start" | "complete"): Promise<void> => {
    if (!activeSubjectId) return;
    setBusyTopicId(topicId);
    setActionError(null);
    setNotice(null);
    try {
      const updated = await api<TeacherSyllabusTopic>(
        `organisations/branches/${branchId}/classes/${classId}/${groupType}/${groupId}/syllabus/topics/${topicId}/${action}`,
        {
          method: "POST",
          body: JSON.stringify({ subjectId: activeSubjectId }),
        },
      );
      setSyllabus((current) =>
        current
          ? {
              ...current,
              topics: current.topics.map((item) => (item.id === updated.id ? updated : item)),
            }
          : current,
      );
      setNotice(action === "start" ? "Topic marked as started." : "Topic marked as complete.");
    } catch (reason: unknown) {
      setActionError(extractErrorMessage(reason, `Could not ${action} topic.`));
    } finally {
      setBusyTopicId(null);
    }
  };

  return (
    <Stack spacing={2}>
      {subjects && subjects.length > 1 && activeSubjectId && (
        <Box>
          <TextField
            select
            label="Subject"
            size="small"
            value={activeSubjectId}
            disabled={Boolean(busyTopicId)}
            onChange={(event) => onSubjectChange?.(event.target.value)}
            sx={{ minWidth: 220 }}
          >
            {subjects.map((subject) => (
              <MenuItem key={subject.subjectId} value={subject.subjectId}>
                {subject.subjectName}
              </MenuItem>
            ))}
          </TextField>
        </Box>
      )}

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} aria-label="Loading syllabus" />
        </Box>
      ) : !activeSubjectId ? (
        <Alert severity="info">No subject selected for this class.</Alert>
      ) : !syllabus || syllabus.topics.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
          <Typography color="text.secondary">
            No syllabus has been set for this subject yet.
          </Typography>
        </Paper>
      ) : (
        <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
          <Stack spacing={1.5} sx={{ p: 2, display: { xs: "flex", md: "none" } }}>
            {syllabus.topics.map((topic) => {
              const isCompleted = Boolean(topic.coveredOn);
              const isStarted = Boolean(topic.startedOn);
              const isBusy = busyTopicId === topic.id;
              return (
                <Paper key={topic.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                  <Stack spacing={1.25}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                      <Typography variant="subtitle1" fontWeight={700}>
                        {topic.topic}
                      </Typography>
                      {isCompleted ? (
                        <Chip label="Done" color="success" size="small" />
                      ) : isStarted ? (
                        <Chip label="In progress" color="info" size="small" />
                      ) : (
                        <Chip label="Not started" size="small" variant="outlined" />
                      )}
                    </Stack>
                    {topic.details && (
                      <Typography variant="body2" color="text.secondary">
                        {topic.details}
                      </Typography>
                    )}
                    {(isCompleted || isStarted) && (
                      <Typography variant="caption" color="text.secondary">
                        {isCompleted
                          ? `Started: ${topic.startedOn} · Done: ${topic.coveredOn}`
                          : `Started: ${topic.startedOn}`}
                      </Typography>
                    )}
                    {!isStarted ? (
                      <Button
                        size="medium"
                        variant="outlined"
                        disabled={Boolean(busyTopicId)}
                        onClick={() => void updateTopicProgress(topic.id, "start")}
                        fullWidth
                      >
                        {isBusy ? "Starting..." : "Start topic"}
                      </Button>
                    ) : !isCompleted ? (
                      <Button
                        size="medium"
                        variant="contained"
                        disabled={Boolean(busyTopicId)}
                        onClick={() => void updateTopicProgress(topic.id, "complete")}
                        fullWidth
                      >
                        {isBusy ? "Saving..." : "Mark done"}
                      </Button>
                    ) : null}
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
          <TableContainer sx={{ display: { xs: "none", md: "block" } }}>
            <Table aria-label="Subject syllabus" sx={{ minWidth: 640 }}>
              <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                <TableRow>
                  <TableCell>Topic</TableCell>
                  <TableCell>Details</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Dates</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {syllabus.topics.map((topic) => {
                  const isCompleted = Boolean(topic.coveredOn);
                  const isStarted = Boolean(topic.startedOn);
                  const isBusy = busyTopicId === topic.id;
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
                      <TableCell data-label="Action" align="right">
                        {!isStarted ? (
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={Boolean(busyTopicId)}
                            onClick={() => void updateTopicProgress(topic.id, "start")}
                          >
                            {isBusy ? "Starting..." : "Start topic"}
                          </Button>
                        ) : !isCompleted ? (
                          <Button
                            size="small"
                            variant="contained"
                            disabled={Boolean(busyTopicId)}
                            onClick={() => void updateTopicProgress(topic.id, "complete")}
                          >
                            {isBusy ? "Completing..." : "Mark complete"}
                          </Button>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            Done
                          </Typography>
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
    </Stack>
  );
}
