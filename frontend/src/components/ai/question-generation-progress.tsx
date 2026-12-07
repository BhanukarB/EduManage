"use client";

import { useEffect, useRef, type ReactElement } from "react";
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
import { useAiJobPolling } from "@/lib/use-ai";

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

export function RowQuestionGenerationProgress({
  jobId,
  documentId,
  startedInSession,
  onCompleted,
  onDismiss,
  onViewResults,
}: {
  jobId: string;
  documentId: string;
  startedInSession: boolean;
  onCompleted: (documentId: string, job: AiJobDto) => void;
  onDismiss: (documentId: string) => void;
  onViewResults?: (documentId: string) => void;
}): ReactElement | null {
  const notifiedRef = useRef(false);
  const { job, polling, retrying, error, retry } = useAiJobPolling(jobId, (completedJob) => {
    if (!notifiedRef.current) {
      notifiedRef.current = true;
      onCompleted(documentId, completedJob);
    }
  });

  const isCompleted = job?.status === 2;

  useEffect(() => {
    if (isCompleted && !startedInSession) {
      onDismiss(documentId);
    }
  }, [isCompleted, startedInSession, documentId, onDismiss]);

  if (isCompleted && !startedInSession) {
    return null;
  }

  if (!job && !polling && !error) {
    return null;
  }

  const result = job?.result ?? null;
  const requested = result?.requestedCount ?? null;
  const reused = result?.reusedCount ?? null;
  const generated = result?.generatedCount ?? null;
  const questionIds = Array.isArray(result?.questionIds) ? result.questionIds : [];
  const totalAvailable = result?.totalAvailable ?? questionIds.length;
  const partialReason = result?.partialCompletionReason ?? null;

  const isRunning = job ? job.status === 0 || job.status === 1 : polling;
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
    <Box
      sx={{
        p: 1.25,
        borderRadius: 1.5,
        border: "1px solid",
        borderColor: isFailed
          ? "error.light"
          : isPartial
            ? "warning.light"
            : isCompleted
              ? "success.light"
              : "primary.light",
        bgcolor: "background.paper",
        color: "text.primary",
      }}
    >
      <Stack spacing={1}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          useFlexGap
        >
          <Stack direction="row" spacing={0.75} alignItems="center">
            <AutoAwesomeOutlined
              color={isFailed ? "error" : isCompleted ? "success" : "primary"}
              sx={{ fontSize: 16 }}
            />
            <Typography variant="caption" fontWeight={600}>
              {isFailed
                ? "Question generation failed"
                : isPartial
                  ? "Partially completed"
                  : isCompleted
                    ? "Question generation completed"
                    : isRetryingAttempt
                      ? job?.status === 0
                        ? `Waiting to retry (attempt ${currentAttempt}/${maxAttempts})...`
                        : `Retrying (attempt ${currentAttempt}/${maxAttempts})...`
                      : "Generating questions..."}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            {isFailed && (
              <Button
                size="small"
                variant="outlined"
                color="error"
                startIcon={<RefreshOutlined sx={{ fontSize: 14 }} />}
                disabled={retrying}
                onClick={() => void retry()}
                sx={{ py: 0.25, px: 1, fontSize: "0.75rem" }}
              >
                {retrying ? "Retrying..." : "Retry"}
              </Button>
            )}
            {isCompleted && onViewResults && questionIds.length > 0 && (
              <Button
                size="small"
                variant="contained"
                onClick={() => onViewResults(documentId)}
                sx={{ py: 0.25, px: 1, fontSize: "0.75rem" }}
              >
                View {questionIds.length}
              </Button>
            )}
            {!isRunning && (
              <Button
                size="small"
                variant="text"
                onClick={() => onDismiss(documentId)}
                sx={{ py: 0.25, px: 0.75, minWidth: 0, fontSize: "0.75rem" }}
              >
                Dismiss
              </Button>
            )}
          </Stack>
        </Stack>

        {isRunning && (
          <LinearProgress
            variant={progressValue !== undefined ? "determinate" : "indeterminate"}
            value={progressValue}
            sx={{ borderRadius: 1, height: 5 }}
          />
        )}

        {(requested !== null || reused !== null || generated !== null || totalAvailable > 0) && (
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
            {typeof requested === "number" && (
              <Chip size="small" variant="outlined" label={`Req: ${requested}`} sx={{ height: 20, fontSize: "0.7rem" }} />
            )}
            {typeof reused === "number" && reused > 0 && (
              <Chip size="small" variant="outlined" color="info" label={`Reused: ${reused}`} sx={{ height: 20, fontSize: "0.7rem" }} />
            )}
            {typeof generated === "number" && (
              <Chip size="small" variant="outlined" color="secondary" label={`New: ${generated}`} sx={{ height: 20, fontSize: "0.7rem" }} />
            )}
            {typeof requested === "number" && (
              <Chip
                size="small"
                color={isPartial ? "warning" : isCompleted ? "success" : "default"}
                label={`${totalAvailable}/${requested}`}
                sx={{ height: 20, fontSize: "0.7rem" }}
              />
            )}
          </Stack>
        )}

        {(error || (isFailed && job?.error_message)) && (
          <Typography variant="caption" color="error.main">
            {error || job?.error_message || "Question generation failed."}
          </Typography>
        )}
      </Stack>
    </Box>
  );
}
