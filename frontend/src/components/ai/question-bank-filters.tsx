"use client";

import type { ReactElement } from "react";
import {
  Box,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
} from "@mui/material";
import ClearOutlined from "@mui/icons-material/ClearOutlined";
import SearchOutlined from "@mui/icons-material/SearchOutlined";
import {
  DIFFICULTY_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  type AiTopic,
  type DifficultyLevel,
  type QuestionTypeName,
} from "@/lib/ai-api";

export interface QuestionBankFilterValues {
  documentId: string;
  topicId: string;
  questionType: QuestionTypeName | "";
  difficulty: DifficultyLevel | "";
  verificationStatus: "0" | "1" | "2" | "";
  keyword: string;
}

export interface StudyMaterialFilterOption {
  id: string;
  label: string;
}

export function QuestionBankFilters({
  filters,
  documents,
  topics,
  onChange,
}: {
  filters: QuestionBankFilterValues;
  documents: StudyMaterialFilterOption[];
  topics: AiTopic[];
  onChange: (next: QuestionBankFilterValues) => void;
}): ReactElement {
  const update = <K extends keyof QuestionBankFilterValues>(
    key: K,
    value: QuestionBankFilterValues[K],
  ): void => {
    const next = { ...filters, [key]: value };
    if (key === "documentId") {
      next.topicId = "";
    }
    onChange(next);
  };

  return (
    <Stack spacing={1.5}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr",
            sm: "repeat(2, minmax(0, 1fr))",
            lg: "repeat(5, minmax(0, 1fr))",
          },
          gap: 1.5,
        }}
      >
        <TextField
          select
          size="small"
          label="Study material"
          value={filters.documentId}
          onChange={(event) => update("documentId", event.target.value)}
        >
          <MenuItem value="">All study materials</MenuItem>
          {documents.map((doc) => (
            <MenuItem key={doc.id} value={doc.id}>
              {doc.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          label="Topic"
          value={filters.topicId}
          onChange={(event) => update("topicId", event.target.value)}
        >
          <MenuItem value="">All topics</MenuItem>
          {topics.map((topic) => (
            <MenuItem key={topic.id} value={topic.id}>
              {topic.name}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          label="Question type"
          value={filters.questionType}
          onChange={(event) =>
            update("questionType", event.target.value as QuestionTypeName | "")
          }
        >
          <MenuItem value="">All question types</MenuItem>
          {QUESTION_TYPE_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>
              {opt.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          label="Difficulty level"
          value={filters.difficulty}
          onChange={(event) =>
            update("difficulty", event.target.value as DifficultyLevel | "")
          }
        >
          <MenuItem value="">All difficulty levels</MenuItem>
          {DIFFICULTY_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>
              {opt.label}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          size="small"
          label="Verification status"
          value={filters.verificationStatus}
          onChange={(event) =>
            update("verificationStatus", event.target.value as "0" | "1" | "2" | "")
          }
        >
          <MenuItem value="">All verification statuses</MenuItem>
          <MenuItem value="0">Pending review</MenuItem>
          <MenuItem value="1">Verified</MenuItem>
          <MenuItem value="2">Rejected</MenuItem>
        </TextField>
      </Box>

      <TextField
        size="small"
        fullWidth
        placeholder="Search questions..."
        value={filters.keyword}
        onChange={(event) => update("keyword", event.target.value)}
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchOutlined fontSize="small" color="action" />
              </InputAdornment>
            ),
            endAdornment: filters.keyword ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label="Clear question search"
                  onClick={() => update("keyword", "")}
                >
                  <ClearOutlined fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />
    </Stack>
  );
}
