"use client";

import { useState, type ReactElement } from "react";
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
import { api, extractErrorMessage } from "@/lib/api";
import { sessionLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type { AcademicSession, Subject } from "@/types/domain";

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
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [draft, setDraft] = useState<{ key: string; topics: SyllabusTopicRow[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { data: sessions, loading: sessionsLoading, error: sessionsError } = useApi<AcademicSession[]>(
    `organisations/${orgId}/academic-sessions`,
    { maxAgeMs: 30_000, fallbackError: "Could not load sessions or subjects." },
  );
  const { data: subjects, loading: subjectsLoading, error: subjectsError } = useApi<Subject[]>(
    `organisations/${orgId}/subjects?branchId=${encodeURIComponent(branchId)}`,
    { maxAgeMs: 30_000, fallbackError: "Could not load sessions or subjects." },
  );

  const sessionId = selectedSessionId || (sessions?.find((s) => s.status === 1) ?? sessions?.[0])?.id || "";
  const subjectId = selectedSubjectId || subjects?.[0]?.id || "";
  const syllabusKey = sessionId && subjectId ? `${sessionId}:${subjectId}` : "";
  const syllabusParams = syllabusKey ? new URLSearchParams({ subjectId, academicSessionId: sessionId }) : null;
  const { data: syllabusData, loading: loadingSyllabus, error: syllabusError } = useApi<ClassSyllabusResponse>(
    syllabusParams ? `organisations/${orgId}/branches/${branchId}/classes/${classId}/syllabus?${syllabusParams}` : null,
    { fallbackError: "Could not load syllabus." },
  );

  const loadingMeta = sessionsLoading || subjectsLoading;
  const error = actionError ?? sessionsError ?? subjectsError ?? syllabusError;
  const topics: SyllabusTopicRow[] =
    draft && draft.key === syllabusKey
      ? draft.topics
      : (syllabusData?.topics.map((item) => ({ id: item.id, topic: item.topic ?? "", details: item.details ?? "" })) ?? []);

  const updateTopics = (updater: (current: SyllabusTopicRow[]) => SyllabusTopicRow[]): void => {
    setSuccess(null);
    setDraft({ key: syllabusKey, topics: updater(topics) });
  };

  const addTopic = (): void => {
    updateTopics((current) => [...current, { topic: "", details: "" }]);
  };

  const updateTopic = (index: number, field: "topic" | "details", value: string): void => {
    updateTopics((current) => current.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)));
  };

  const removeTopic = (index: number): void => {
    updateTopics((current) => current.filter((_, idx) => idx !== index));
  };

  const saveSyllabus = async (): Promise<void> => {
    if (!sessionId || !subjectId) return;
    setActionError(null);
    setSuccess(null);

    if (topics.length === 0) {
      setActionError("Add at least one topic before saving the syllabus.");
      return;
    }
    if (topics.some((item) => !item.topic.trim())) {
      setActionError("Every syllabus topic must have a topic title.");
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
      setDraft({
        key: syllabusKey,
        topics: saved.topics.map((item) => ({
          id: item.id,
          topic: item.topic ?? "",
          details: item.details ?? "",
        })),
      });
      setSuccess("Syllabus saved.");
      onSaved?.("Syllabus saved.");
    } catch (reason: unknown) {
      setActionError(extractErrorMessage(reason, "Could not save syllabus."));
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
          onChange={(event) => setSelectedSessionId(event.target.value)}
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
          onChange={(event) => setSelectedSubjectId(event.target.value)}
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
