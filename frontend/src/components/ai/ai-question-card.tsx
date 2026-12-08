"use client";

import { useState, type ReactElement } from "react";
import {
  Box,
  Button,
  Checkbox,
  Chip,
  Collapse,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import CancelOutlined from "@mui/icons-material/CancelOutlined";
import ContentCopyOutlined from "@mui/icons-material/ContentCopyOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import ExpandLessOutlined from "@mui/icons-material/ExpandLessOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import ScheduleOutlined from "@mui/icons-material/ScheduleOutlined";
import {
  formatDifficultyLabel,
  formatQuestionTypeLabel,
  type QuestionDto,
} from "@/lib/ai-api";
import { AiQuestionActions } from "@/components/ai/ai-question-actions";

function VerificationStatusChip({ status }: { status: number }): ReactElement {
  if (status === 1) {
    return (
      <Chip
        size="small"
        icon={<CheckCircleOutline />}
        label="Verified"
        sx={{
          bgcolor: "success.light",
          color: "success.dark",
          "& .MuiChip-icon": { color: "success.dark" },
        }}
      />
    );
  }
  if (status === 2) {
    return (
      <Chip
        size="small"
        icon={<CancelOutlined />}
        label="Rejected"
        sx={{
          bgcolor: "error.light",
          color: "error.dark",
          "& .MuiChip-icon": { color: "error.dark" },
        }}
      />
    );
  }
  return (
    <Chip
      size="small"
      icon={<ScheduleOutlined />}
      label="Pending review"
      sx={{
        bgcolor: "warning.light",
        color: "warning.dark",
        "& .MuiChip-icon": { color: "warning.dark" },
      }}
    />
  );
}

export function AiQuestionCard({
  question,
  indexNumber,
  highlighted = false,
  selectable = false,
  selected = false,
  selectionDisabled = false,
  selectionDisabledReason,
  onToggleSelect,
  canManage,
  canVerify,
  busy,
  onEdit,
  onVerify,
  onReject,
  onOpenSource,
}: {
  question: QuestionDto;
  indexNumber: number;
  highlighted?: boolean;
  selectable?: boolean;
  selected?: boolean;
  selectionDisabled?: boolean;
  selectionDisabledReason?: string;
  onToggleSelect?: (question: QuestionDto) => void;
  canManage: boolean;
  canVerify: boolean;
  busy: boolean;
  onEdit: (question: QuestionDto) => void;
  onVerify: (question: QuestionDto) => void;
  onReject: (question: QuestionDto) => void;
  onOpenSource: (documentId: string, documentName: string, pageNumber: number) => void;
}): ReactElement {
  const [expanded, setExpanded] = useState(true);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  const hasAnswer = question.answer !== undefined || Boolean(question.explanation);
  const correctSet = new Set(question.correctOptions ?? []);

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <Paper
      variant="outlined"
      sx={{
        p: { xs: 2, sm: 2.5 },
        borderRadius: 2.5,
        borderColor: selected || highlighted ? "primary.main" : "divider",
        bgcolor: "background.paper",
      }}
    >
      <Stack spacing={1.5}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "auto 1fr auto",
            columnGap: 1.5,
            rowGap: 1,
            alignItems: "start",
          }}
        >
          <Stack
            direction="row"
            spacing={0.5}
            alignItems="center"
            sx={{
              gridColumn: 1,
              gridRow: 1,
              alignSelf: { xs: "center", sm: "start" },
              mt: { xs: 0, sm: 0.25 },
            }}
          >
            {selectable && (
              <Tooltip
                title={
                  selectionDisabled
                    ? (selectionDisabledReason ?? "Verify this question before sharing")
                    : selected
                      ? "Remove from selection"
                      : "Select for sharing"
                }
              >
                <span>
                  <Checkbox
                    size="small"
                    checked={selected}
                    disabled={selectionDisabled || busy}
                    onChange={() => onToggleSelect?.(question)}
                    inputProps={{
                      "aria-label": `Select question ${indexNumber}`,
                    }}
                    sx={{ p: 0.5 }}
                  />
                </span>
              </Tooltip>
            )}
            <Box
              sx={{
                minWidth: 32,
                height: 32,
                borderRadius: 1.5,
                bgcolor: "rgba(27, 67, 112, 0.08)",
                color: "primary.main",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: "0.875rem",
                flexShrink: 0,
              }}
            >
              {indexNumber}
            </Box>
          </Stack>

          <Stack
            spacing={1}
            sx={{
              gridColumn: { xs: "1 / -1", sm: 2 },
              gridRow: { xs: 2, sm: 1 },
              minWidth: 0,
            }}
          >
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
              <Chip
                size="small"
                label={formatQuestionTypeLabel(question.question_type)}
                sx={{ bgcolor: "info.light", color: "info.dark" }}
              />
              <Chip
                size="small"
                label={formatDifficultyLabel(question.difficulty)}
                sx={{
                  bgcolor:
                    question.difficulty === "hard"
                      ? "error.light"
                      : question.difficulty === "medium"
                        ? "warning.light"
                        : "success.light",
                  color:
                    question.difficulty === "hard"
                      ? "error.dark"
                      : question.difficulty === "medium"
                        ? "warning.dark"
                        : "success.dark",
                }}
              />
              {question.topics.map((topic) => (
                <Chip
                  key={topic.id}
                  size="small"
                  variant="outlined"
                  label={topic.name}
                />
              ))}
            </Stack>

            <Typography variant="subtitle1" sx={{ fontWeight: 600, color: "text.primary" }}>
              {question.question}
            </Typography>
          </Stack>

          <Stack
            direction="row"
            spacing={0.5}
            alignItems="center"
            sx={{
              gridColumn: 3,
              gridRow: 1,
              justifySelf: "end",
              alignSelf: { xs: "center", sm: "start" },
              flexShrink: 0,
            }}
          >
            <VerificationStatusChip status={question.verification_status} />
            <Tooltip title={copiedLabel === "question" ? "Copied question" : "Copy question"}>
              <IconButton
                size="small"
                aria-label="Copy question"
                onClick={() => void copyText(question.question, "question")}
              >
                <ContentCopyOutlined fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Box>

        {Array.isArray(question.options) && question.options.length > 0 && (
          <Stack spacing={0.75} sx={{ pl: { xs: 0, sm: 5.5 } }}>
            {question.options.map((option, idx) => {
              const isCorrect = correctSet.has(option);
              const letter = String.fromCharCode(65 + idx);
              return (
                <Box
                  key={`${question.id}-opt-${idx}`}
                  sx={{
                    px: 1.5,
                    py: 0.75,
                    borderRadius: 1.5,
                    border: "1px solid",
                    borderColor: isCorrect ? "success.main" : "divider",
                    bgcolor: isCorrect ? "success.light" : "background.default",
                    color: isCorrect ? "success.dark" : "text.primary",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 1,
                  }}
                >
                  <Typography variant="body2" sx={{ fontWeight: isCorrect ? 600 : 400 }}>
                    {letter}. {option}
                  </Typography>
                  {isCorrect && (
                    <CheckCircleOutline fontSize="small" sx={{ color: "success.dark" }} />
                  )}
                </Box>
              );
            })}
          </Stack>
        )}

        {hasAnswer && (
          <Box sx={{ pl: { xs: 0, sm: 5.5 } }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
              <Button
                size="small"
                variant="text"
                onClick={() => setExpanded((prev) => !prev)}
                endIcon={expanded ? <ExpandLessOutlined /> : <ExpandMoreOutlined />}
                sx={{ px: 0.5, minWidth: 0 }}
              >
                {expanded ? "Hide answer" : "Show answer"}
              </Button>
              {question.answer && (
                <Button
                  size="small"
                  variant="text"
                  onClick={() => void copyText(question.answer ?? "", "answer")}
                  sx={{ px: 0.5, minWidth: 0 }}
                >
                  {copiedLabel === "answer" ? "Answer copied" : "Copy answer"}
                </Button>
              )}
            </Stack>
            <Collapse in={expanded}>
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 1.5,
                  bgcolor: "rgba(15, 23, 42, 0.04)",
                  border: "1px solid",
                  borderColor: "divider",
                }}
              >
                {question.answer !== undefined && (
                  <Typography variant="body2" sx={{ color: "text.primary" }}>
                    <Box component="span" sx={{ fontWeight: 700 }}>
                      Answer:{" "}
                    </Box>
                    {question.answer}
                  </Typography>
                )}
                {question.explanation && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                    <Box component="span" sx={{ fontWeight: 700, color: "text.primary" }}>
                      Explanation:{" "}
                    </Box>
                    {question.explanation}
                  </Typography>
                )}
              </Box>
            </Collapse>
          </Box>
        )}

        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          alignItems={{ sm: "center" }}
          justifyContent="space-between"
          sx={{ pl: { xs: 0, sm: 5.5 }, pt: 0.5 }}
        >
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
            {question.sources.map((src, idx) => (
              <Button
                key={`${src.documentId}-${src.chunkId}-${idx}`}
                size="small"
                variant="text"
                startIcon={<DescriptionOutlined fontSize="small" />}
                onClick={() => onOpenSource(src.documentId, src.documentName, src.pageNumber)}
                sx={{ px: 0.75, color: "text.secondary", fontWeight: 500 }}
              >
                {src.documentName} · Page {src.pageNumber}
              </Button>
            ))}
          </Stack>

          <AiQuestionActions
            verificationStatus={question.verification_status}
            canManage={canManage}
            canVerify={canVerify}
            busy={busy}
            onEdit={() => onEdit(question)}
            onVerify={() => onVerify(question)}
            onReject={() => onReject(question)}
          />
        </Stack>
      </Stack>
    </Paper>
  );
}
