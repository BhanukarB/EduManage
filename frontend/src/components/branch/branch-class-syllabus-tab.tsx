"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import DeleteOutline from "@mui/icons-material/DeleteOutline";
import { api, extractErrorMessage, readApi } from "@/lib/api";

interface AcademicSession {
  id: string;
  sessionName?: string;
  name?: string;
  status?: number;
}

interface Subject {
  id: string;
  subjectName: string;
  subjectCode: string;
}

interface SyllabusTopicRow {
  id?: string;
  topic: string;
  details: string;
}

interface ClassSyllabusResponse {
  syllabusId: string | null;
  topics: Array<{
    id: string;
    syllabusId: string;
    topic: string;
    details: string | null;
  }>;
}

function sessionLabel(session: AcademicSession): string {
  const base = session.sessionName?.trim() || session.name?.trim() || session.id;
  if (session.status === undefined) return base;
  return `${base} (${session.status === 1 ? "Active" : "Inactive"})`;
}

export function BranchClassSyllabusTab({
  orgId,
  branchId,
  classId,
  onSaved,
}: {
  orgId: string;
  branchId: string;
  classId: string;
  onSaved?: (message: string) => void;
}): ReactElement {
  const [sessions, setSessions] = useState<AcademicSession[] | null>(null);
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [topics, setTopics] = useState<SyllabusTopicRow[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [loadingSyllabus, setLoadingSyllabus] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingMeta(true);
    setError(null);
    Promise.all([
      readApi<AcademicSession[]>(`organisations/${orgId}/academic-sessions`, 30_000),
      readApi<Subject[]>(`organisations/${orgId}/subjects?branchId=${encodeURIComponent(branchId)}`, 30_000),
    ])
      .then(([sessionList, subjectList]) => {
        if (!active) return;
        setSessions(sessionList);
        setSubjects(subjectList);
        const defaultSession = sessionList.find((s) => s.status === 1) ?? sessionList[0];
        if (defaultSession) setSessionId((prev) => prev || defaultSession.id);
        if (subjectList[0]) setSubjectId((prev) => prev || subjectList[0].id);
      })
      .catch((reason: unknown) => {
        if (active) setError(extractErrorMessage(reason, "Could not load sessions or subjects."));
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, [orgId, branchId]);

  useEffect(() => {
    if (!sessionId || !subjectId) return;
    let active = true;
    setLoadingSyllabus(true);
    setError(null);
    setSuccess(null);
    const params = new URLSearchParams({
      subjectId,
      academicSessionId: sessionId,
    });
    readApi<ClassSyllabusResponse>(
      `organisations/${orgId}/branches/${branchId}/classes/${classId}/syllabus?${params}`,
    )
      .then((data) => {
        if (!active) return;
        setTopics(
          data.topics.map((item) => ({
            id: item.id,
            topic: item.topic ?? "",
            details: item.details ?? "",
          })),
        );
      })
      .catch((reason: unknown) => {
        if (active) {
          setTopics([]);
          setError(extractErrorMessage(reason, "Could not load syllabus."));
        }
      })
      .finally(() => {
        if (active) setLoadingSyllabus(false);
      });
    return () => {
      active = false;
    };
  }, [orgId, branchId, classId, sessionId, subjectId]);

  const addTopic = (): void => {
    setSuccess(null);
    setTopics((current) => [...current, { topic: "", details: "" }]);
  };

  const updateTopic = (index: number, field: "topic" | "details", value: string): void => {
    setSuccess(null);
    setTopics((current) =>
      current.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    );
  };

  const removeTopic = (index: number): void => {
    setSuccess(null);
    setTopics((current) => current.filter((_, idx) => idx !== index));
  };

  const saveSyllabus = async (): Promise<void> => {
    if (!sessionId || !subjectId) return;
    setError(null);
    setSuccess(null);

    if (topics.length === 0) {
      setError("Add at least one topic before saving the syllabus.");
      return;
    }
    if (topics.some((item) => !item.topic.trim())) {
      setError("Every syllabus topic must have a topic title.");
      return;
    }

    setSaving(true);
    try {
      const saved = await api<ClassSyllabusResponse>(
        `organisations/${orgId}/branches/${branchId}/classes/${classId}/syllabus`,
        {
          method: "PUT",
          body: JSON.stringify({
            subjectId,
            academicSessionId: sessionId,
            topics: topics.map((item) => ({
              ...(item.id ? { id: item.id } : {}),
              topic: item.topic.trim(),
              details: item.details.trim(),
            })),
          }),
        },
      );
      setTopics(
        saved.topics.map((item) => ({
          id: item.id,
          topic: item.topic ?? "",
          details: item.details ?? "",
        })),
      );
      setSuccess("Syllabus saved.");
      onSaved?.("Syllabus saved.");
    } catch (reason: unknown) {
      setError(extractErrorMessage(reason, "Could not save syllabus."));
    } finally {
      setSaving(false);
    }
  };

  if (loadingMeta) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
        <CircularProgress size={24} aria-label="Loading syllabus options" />
      </Box>
    );
  }

  return (
    <Stack spacing={2.5}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ sm: "center" }}
        justifyContent="space-between"
        spacing={2}
      >
        <Typography variant="h6" fontWeight={700}>
          Syllabus
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<AddOutlined />}
            disabled={!sessionId || !subjectId || saving}
            onClick={addTopic}
          >
            Add topic
          </Button>
          <Button
            variant="contained"
            size="small"
            disabled={!sessionId || !subjectId || saving || loadingSyllabus}
            onClick={() => void saveSyllabus()}
          >
            {saving ? "Saving..." : "Save syllabus"}
          </Button>
        </Stack>
      </Stack>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField
          select
          size="small"
          label="Academic session"
          value={sessionId}
          onChange={(event) => setSessionId(event.target.value)}
          sx={{ minWidth: 240 }}
        >
          {(sessions ?? []).map((session) => (
            <MenuItem key={session.id} value={session.id}>
              {sessionLabel(session)}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          label="Subject"
          value={subjectId}
          onChange={(event) => setSubjectId(event.target.value)}
          sx={{ minWidth: 240 }}
        >
          {(subjects ?? []).map((subject) => (
            <MenuItem key={subject.id} value={subject.id}>
              {subject.subjectName} ({subject.subjectCode})
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      {sessions && sessions.length === 0 && (
        <Alert severity="info">No academic sessions have been created for this organisation yet.</Alert>
      )}
      {subjects && subjects.length === 0 && (
        <Alert severity="info">No subjects are assigned to this branch yet.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {success && <Alert severity="success">{success}</Alert>}

      {loadingSyllabus ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} aria-label="Loading syllabus" />
        </Box>
      ) : topics.length === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, textAlign: "center", borderRadius: 2 }}>
          <Typography color="text.secondary" sx={{ mb: 1.5 }}>
            No syllabus topics set for this subject and academic session yet.
          </Typography>
          <Button
            variant="outlined"
            size="small"
            startIcon={<AddOutlined />}
            disabled={!sessionId || !subjectId}
            onClick={addTopic}
          >
            Add first topic
          </Button>
        </Paper>
      ) : (
        <Stack spacing={2}>
          {topics.map((item, index) => (
            <Paper key={item.id ?? `new-${index}`} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Stack direction="row" alignItems="flex-start" spacing={2}>
                <Typography
                  variant="body2"
                  fontWeight={700}
                  color="text.secondary"
                  sx={{ pt: 1, minWidth: 24 }}
                >
                  {index + 1}.
                </Typography>
                <Stack spacing={1.5} sx={{ flex: 1 }}>
                  <TextField
                    required
                    size="small"
                    label={`Topic ${index + 1}`}
                    value={item.topic}
                    onChange={(event) => updateTopic(index, "topic", event.target.value)}
                    fullWidth
                  />
                  <TextField
                    size="small"
                    label="Details"
                    multiline
                    minRows={2}
                    value={item.details}
                    onChange={(event) => updateTopic(index, "details", event.target.value)}
                    fullWidth
                  />
                </Stack>
                <IconButton
                  aria-label={`Remove topic ${index + 1}`}
                  color="error"
                  onClick={() => removeTopic(index)}
                  disabled={saving}
                >
                  <DeleteOutline />
                </IconButton>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
