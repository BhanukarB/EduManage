"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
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
        <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
          <TableContainer>
            <Table className="mobile-records" aria-label={labelTitle} sx={{ minWidth: 640 }}>
              <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                <TableRow>
                  <TableCell>Topic</TableCell>
                  <TableCell>Details</TableCell>
                  <TableCell>Uploaded by</TableCell>
                  <TableCell align="right">File</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {materialsPage?.items.map((item) => {
                  const topicTags = item.topic
                    .split(",")
                    .map((part) => part.trim())
                    .filter(Boolean);
                  return (
                    <TableRow key={item.id} hover>
                      <TableCell sx={{ fontWeight: 600 }}>
                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                          {topicTags.length > 0 ? (
                            topicTags.map((tag, index) => (
                              <Chip key={`${item.id}-topic-${index}`} label={tag} size="small" variant="outlined" />
                            ))
                          ) : (
                            item.topic
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell data-label="Details">{item.detail || "—"}</TableCell>
                      <TableCell data-label="Uploaded by">{item.teacherName || "Teacher"}</TableCell>
                      <TableCell data-label="File" align="right">
                        <MaterialViewerDialog
                          title={item.topic}
                          contentPath={`organisations/branches/${branchId}/student-classes/${groupType}/${groupId}/study-materials/${item.id}/content`}
                          autoOpen={Boolean(autoOpenMaterialId && item.id === autoOpenMaterialId)}
                          onAutoOpened={onAutoOpened}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!materialsPage?.items.length && (
                  <TableRow>
                    <TableCell colSpan={4} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        No active {labelSingular} found for this subject.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          {materialsPage && (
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
          )}
        </Paper>
      )}
    </Stack>
  );
}
