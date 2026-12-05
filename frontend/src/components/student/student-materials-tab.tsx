"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  TablePagination,
  TextField,
  Typography,
} from "@mui/material";
import { useApi } from "@/lib/use-api";
import { MaterialViewerDialog } from "@/components/materials/material-viewer-dialog";

export type StudentMaterialType = 1 | 2;

interface StudentMaterialItem {
  id: string;
  detail: string | null;
  topic: string;
  teacherName: string | null;
  materialType: number;
  createdAt: string;
}

interface StudentMaterialPage {
  items: StudentMaterialItem[];
  total: number;
  page: number;
  pageSize: number;
}

export function StudentMaterialsTab({
  branchId,
  groupType,
  groupId,
  subjectId,
  materialType,
  autoOpenMaterialId,
  onAutoOpened,
}: {
  branchId: string;
  groupType: "sections" | "batches";
  groupId: string;
  subjectId: string;
  materialType: StudentMaterialType;
  autoOpenMaterialId?: string | null;
  onAutoOpened?: () => void;
}): ReactElement {
  const isQuestionMaterial = materialType === 1;
  const labelSingular = isQuestionMaterial ? "question material" : "study material";
  const labelTitle = isQuestionMaterial ? "Question material" : "Study material";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const queryParams = new URLSearchParams({
    subjectId,
    materialType: String(materialType),
    page: String(page),
    pageSize: String(pageSize),
  });
  if (debouncedSearch) queryParams.set("search", debouncedSearch);

  const listPath = `organisations/branches/${branchId}/student-classes/${groupType}/${groupId}/study-materials?${queryParams}`;
  const { data: materialsPage, loading, error } = useApi<StudentMaterialPage>(listPath, {
    fallbackError: `Could not load ${labelSingular}.`,
  });

  return (
    <Stack spacing={2}>
      <Box sx={{ display: "flex", justifyContent: "flex-start" }}>
        <TextField
          size="small"
          label="Search topic"
          placeholder="Search by topic..."
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          sx={{ minWidth: { xs: "100%", sm: 280 } }}
        />
      </Box>

      {error && <Alert severity="error">{error}</Alert>}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} aria-label={`Loading ${labelSingular}`} />
        </Box>
      ) : (
        <>
          {!materialsPage?.items.length ? (
            <Paper variant="outlined" sx={{ p: 4, textAlign: "center", borderRadius: "12px" }}>
              <Typography color="text.secondary">
                No active {labelSingular} found for this subject.
              </Typography>
            </Paper>
          ) : (
            <Box
              aria-label={labelTitle}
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
              {materialsPage.items.map((item) => {
                const topicTags = item.topic
                  .split(",")
                  .map((part) => part.trim())
                  .filter(Boolean);
                return (
                  <Paper
                    key={item.id}
                    sx={{
                      p: { xs: 2, sm: 2.5 },
                      borderRadius: "12px",
                      bgcolor: "secondary.main",
                      color: "secondary.contrastText",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: 1.5,
                      boxShadow: "0 4px 14px rgba(46, 138, 153, 0.18)",
                    }}
                  >
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                      {topicTags.length > 0 ? (
                        topicTags.map((tag, index) => (
                          <Chip
                            key={`${item.id}-topic-${index}`}
                            label={tag}
                            size="small"
                            sx={{
                              bgcolor: "rgba(255, 255, 255, 0.18)",
                              color: "secondary.contrastText",
                              fontWeight: 600,
                            }}
                          />
                        ))
                      ) : (
                        <Typography variant="subtitle1" fontWeight={700}>
                          {item.topic}
                        </Typography>
                      )}
                    </Stack>

                    <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.88)" }}>
                      {item.detail || "—"}
                    </Typography>

                    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ pt: 0.5 }}>
                      <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.82)" }}>
                        {item.teacherName || "Teacher"}
                      </Typography>
                      <Box
                        sx={{
                          "& .MuiButton-outlined": {
                            color: "secondary.contrastText",
                            borderColor: "rgba(255, 255, 255, 0.45)",
                            bgcolor: "rgba(255, 255, 255, 0.1)",
                            "&:hover": {
                              borderColor: "secondary.contrastText",
                              bgcolor: "rgba(255, 255, 255, 0.2)",
                            },
                          },
                        }}
                      >
                        <MaterialViewerDialog
                          title={item.topic}
                          contentPath={`organisations/branches/${branchId}/student-classes/${groupType}/${groupId}/study-materials/${item.id}/content`}
                          autoOpen={Boolean(autoOpenMaterialId && item.id === autoOpenMaterialId)}
                          onAutoOpened={onAutoOpened}
                        />
                      </Box>
                    </Stack>
                  </Paper>
                );
              })}
            </Box>
          )}
          {materialsPage && materialsPage.total > 0 && (
            <Paper variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
              <TablePagination
                component="div"
                count={materialsPage.total}
                page={materialsPage.page - 1}
                rowsPerPage={materialsPage.pageSize}
                rowsPerPageOptions={Array.from(new Set([5, 10, 25, 50, materialsPage.pageSize])).sort((a, b) => a - b)}
                onPageChange={(_, index) => setPage(index + 1)}
                onRowsPerPageChange={(event) => {
                  setPage(1);
                  setPageSize(Number(event.target.value));
                }}
              />
            </Paper>
          )}
        </>
      )}
    </Stack>
  );
}
