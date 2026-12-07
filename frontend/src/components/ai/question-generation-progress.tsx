"use client";

import type { ReactElement } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import RefreshOutlined from "@mui/icons-material/RefreshOutlined";
import type { AiJobDto } from "@/lib/ai-api";

export function QuestionGenerationProgress({
  job,
  polling,
  retrying,
  error,
  documentLabel,
  onRetry,
  onDismiss,
  onViewResults,
}: {
  job: AiJobDto | null;
  polling: boolean;
  retrying: boolean;
  error: string | null;
  documentLabel?: string;
  onRetry: () => void;
  onDismiss: () => void;
  onViewResults?: (questionIds: string[]) => void;
}): ReactElement | null {
  if (!job && !polling && !error) return null;

  const result = job?.result ?? null;
  const requested = result?.requestedCount ?? null;
  const reused = result?.reusedCount ?? null;
  const generated = result?.generatedCount ?? null;
  const questionIds = Array.isArray(result?.questionIds) ? result.questionIds : [];
  const totalAvailable = result?.totalAvailable ?? questionIds.length;
  const partialReason = result?.partialCompletionReason ?? null;

  const isRunning = job ? job.status === 0 || job.status === 1 : polling;
  const isCompleted = job?.status === 2;
  const isFailed = job?.status === 3;
  const retryCount = job?.retry_count ?? 0;
  const maxAttempts = job?.max_attempts ?? 3;
  const currentAttempt = Math.min(maxAttempts, retryCount + 1);
  const isRetryingAttempt = isRunning && retryCount > 0;
  const isPartial =
    isCompleted &&
    ((typeof requested === "number" && totalAvailable < requested) || Boolean(partialReason));

  const progressValue =
    typeof requested === "number" && requested > 0
      ? Math.min(100, Math.round((totalAvailable / requested) * 100))
      : undefined;

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderRadius: 2,
        borderColor: isFailed
          ? "error.main"
          : isPartial
            ? "warning.main"
            : isCompleted
              ? "success.main"
              : "primary.main",
        bgcolor: "background.paper",
      }}
    >
      <Stack spacing={1.5}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          alignItems={{ sm: "center" }}
          justifyContent="space-between"
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <AutoAwesomeOutlined color={isFailed ? "error" : "primary"} fontSize="small" />
            <Typography variant="subtitle2">
              {isFailed
                ? "Question generation failed"
                : isPartial
                  ? "Question generation partially completed"
                  : isCompleted
                    ? "Question generation completed"
                    : isRetryingAttempt
                      ? job?.status === 0
                        ? `Waiting to retry question generation (attempt ${currentAttempt} of ${maxAttempts})...`
                        : `Retrying question generation (attempt ${currentAttempt} of ${maxAttempts})...`
                      : "Generating questions..."}
            </Typography>
            {documentLabel && (
              <Typography variant="caption" color="text.secondary">
                ({documentLabel})
              </Typography>
            )}
          </Stack>
          <Stack direction="row" spacing={1} alignItems="center">
            {isFailed && (
              <Button
                size="small"
                variant="outlined"
                color="error"
                startIcon={<RefreshOutlined />}
                disabled={retrying}
                onClick={onRetry}
              >
                {retrying ? "Retrying..." : "Retry"}
              </Button>
            )}
            {isCompleted && onViewResults && questionIds.length > 0 && (
              <Button
                size="small"
                variant="contained"
                onClick={() => onViewResults(questionIds)}
              >
                View {questionIds.length} {questionIds.length === 1 ? "question" : "questions"}
              </Button>
            )}
            {!isRunning && (
              <Button size="small" variant="text" onClick={onDismiss}>
                Dismiss
              </Button>
            )}
          </Stack>
        </Stack>

        {isRunning && (
          <Box>
            <LinearProgress
              variant={progressValue !== undefined ? "determinate" : "indeterminate"}
              value={progressValue}
              sx={{ borderRadius: 1, height: 6 }}
            />
          </Box>
        )}

        {(requested !== null ||
          reused !== null ||
          generated !== null ||
          totalAvailable > 0 ||
          retryCount > 0) && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {retryCount > 0 && (
              <Chip
                size="small"
                variant="outlined"
                color={isFailed ? "error" : "warning"}
                label={
                  isFailed
                    ? `Attempts: ${retryCount} of ${maxAttempts}`
                    : `Attempt ${currentAttempt} of ${maxAttempts}`
                }
              />
            )}
            {typeof requested === "number" && (
              <Chip size="small" variant="outlined" label={`Requested: ${requested}`} />
            )}
            {typeof reused === "number" && (
              <Chip size="small" variant="outlined" color="info" label={`Reused: ${reused}`} />
            )}
            {typeof generated === "number" && (
              <Chip
                size="small"
                variant="outlined"
                color="secondary"
                label={`Newly generated: ${generated}`}
              />
            )}
            {typeof requested === "number" && (
              <Chip
                size="small"
                color={isPartial ? "warning" : isCompleted ? "success" : "default"}
                label={`Available: ${totalAvailable} of ${requested}`}
              />
            )}
          </Stack>
        )}

        {isRetryingAttempt && job?.error_message && (
          <Alert severity="warning" variant="outlined">
            Last attempt failed: {job.error_message}
          </Alert>
        )}

        {isPartial && partialReason && (
          <Alert severity="warning" variant="outlined">
            {partialReason}
          </Alert>
        )}

        {(error || (isFailed && job?.error_message)) && (
          <Alert severity="error" variant="outlined">
            {error || job?.error_message || "Question generation failed."}
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}
