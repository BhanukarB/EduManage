"use client";

import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link as MuiLink,
  MenuItem,
  Paper,
  Snackbar,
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
import PersonAddOutlined from "@mui/icons-material/PersonAddOutlined";
import SwapHorizOutlined from "@mui/icons-material/SwapHorizOutlined";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { EnrollStudentDialog, TransferStudentDialog, type BranchStudentRecord } from "./student-dialogs";
import { readBranchIdentity, type BranchSummary } from "./branch-data";
import { useActiveContextQuery } from "@/lib/active-context";
import { extractErrorMessage } from "@/lib/api";
import { formatPersonName, sessionLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type { AcademicSession, BranchClass } from "@/types/domain";

interface BranchStudentPage {
  items: BranchStudentRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export function BranchStudentsPage({ orgId, branchId }: { orgId: string; branchId: string }): ReactElement {
  const contextQuery = useActiveContextQuery();
  const searchParams = useSearchParams();
  const [branch, setBranch] = useState<BranchSummary["branch"] | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);

  const [classFilter, setClassFilter] = useState(searchParams.get("classId") ?? "");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [addOpen, setAddOpen] = useState(searchParams.get("action") === "add");
  const [transferStudent, setTransferStudent] = useState<BranchStudentRecord | null>(null);
  const [detailStudent, setDetailStudent] = useState<BranchStudentRecord | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void readBranchIdentity(orgId, branchId)
      .then((identity) => {
        if (active) setBranch(identity);
      })
      .catch((reason: unknown) => {
        if (active) setBranchError(extractErrorMessage(reason, "Could not load branch details."));
      });
    return () => { active = false; };
  }, [orgId, branchId]);

  const { data: classesData, loading: classesLoading, error: classesError } = useApi<BranchClass[]>(
    `organisations/branches/${branchId}/classes`,
    { maxAgeMs: 30_000, fallbackError: "Could not load classes." },
  );
  const { data: sessions, error: sessionsError } = useApi<AcademicSession[]>(
    "organisations/academic-sessions",
    { maxAgeMs: 30_000, fallbackError: "Could not load academic years." },
  );

  const classes = classesData ?? [];
  const activeSession = sessions?.find((item) => item.status === 1) ?? null;
  const isSchool = branch ? branch.type === 1 : true;

  const studentParams = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  if (classFilter) studentParams.set("classId", classFilter);
  if (search.trim()) studentParams.set("search", search.trim());

  const { data: studentsData, loading: studentsLoading, error: studentsError, reload: reloadStudents } = useApi<BranchStudentPage>(
    branch ? `organisations/branches/${branchId}/students?${studentParams}` : null,
    { fallbackError: "Could not load students." },
  );

  const error = branchError ?? classesError ?? sessionsError ?? studentsError;
  const transferLabel = isSchool ? "Change Class / Section" : "Change Class / Batch";

  return (
    <BranchWorkspace maxWidth={1200}>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
        <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">
          Home
        </MuiLink>
        <Typography color="text.primary">Students</Typography>
      </Breadcrumbs>

      <PageHeader
        title="Students"
        subtitle={
          branch
            ? `${branch.branchName}${activeSession ? ` · ${sessionLabel(activeSession)}` : ""}`
            : undefined
        }
        action={
          <Button
            variant="contained"
            startIcon={<PersonAddOutlined />}
            disabled={!branch || classesLoading || !classes.length}
            onClick={() => setAddOpen(true)}
          >
            Add Student
          </Button>
        }
      />

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {!branch && !branchError ? (
        <PanelLoading padding={10} />
      ) : (
        <Stack spacing={2.5}>
          {branch && classesData && classesData.length === 0 && (
            <Alert
              severity="info"
              action={
                <Button component={Link} href={`/classes${contextQuery}`} color="inherit" size="small">
                  Create a class
                </Button>
              }
            >
              Create a class and {isSchool ? "section" : "batch"} before enrolling students.
            </Alert>
          )}

          {sessions && !activeSession && (
            <Alert severity="info">
              No active academic year found. Enrolling or transferring students requires an active academic year.
            </Alert>
          )}

          <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2.5 }}>
              <TextField
                size="small"
                label="Search students"
                placeholder="Name, email, or enrolment number"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                sx={{ flex: 1 }}
              />
              <TextField
                select
                size="small"
                label="Filter by class"
                value={classFilter}
                onChange={(event) => {
                  setClassFilter(event.target.value);
                  setPage(1);
                }}
                slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
                sx={{ minWidth: { xs: "100%", sm: 240 } }}
              >
                <MenuItem value="">All classes</MenuItem>
                {classes.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.className}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            {studentsLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", py: 5 }}>
                <CircularProgress size={24} aria-label="Loading students" />
              </Box>
            ) : (
              <Paper variant="outlined" sx={{ borderRadius: 2, overflow: "hidden" }}>
                <TableContainer>
                  <Table className="mobile-records" aria-label="Branch students" sx={{ minWidth: 660 }}>
                    <TableHead sx={{ bgcolor: "action.hover", "& th": { fontWeight: 700 } }}>
                      <TableRow>
                        <TableCell scope="col">Student</TableCell>
                        <TableCell scope="col">Enrolment number</TableCell>
                        <TableCell scope="col">Class &amp; {isSchool ? "Section" : "Batch"}</TableCell>
                        <TableCell scope="col" align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {studentsData?.items.map((student) => {
                        const groupLabel = isSchool
                          ? (student.sectionCode ? `Section ${student.sectionCode}` : "No section")
                          : (student.batchName || "No batch");
                        return (
                          <TableRow
                            hover
                            key={student.id}
                            sx={{ "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" } }}
                          >
                            <TableCell>
                              <Button
                                variant="text"
                                onClick={() => setDetailStudent(student)}
                                sx={{ textTransform: "none", fontWeight: 700, p: 0, textAlign: "left" }}
                              >
                                {formatPersonName(student)}
                              </Button>
                            </TableCell>
                            <TableCell data-label="Enrolment number">{student.enrollmentNumber}</TableCell>
                            <TableCell data-label={isSchool ? "Class & Section" : "Class & Batch"}>
                              {student.className} · {groupLabel}
                            </TableCell>
                            <TableCell data-label="Actions" align="right">
                              <Stack direction="row" spacing={1} justifyContent={{ xs: "flex-start", sm: "flex-end" }} flexWrap="wrap">
                                <Button size="small" onClick={() => setDetailStudent(student)}>
                                  Details
                                </Button>
                                <Button
                                  size="small"
                                  startIcon={<SwapHorizOutlined />}
                                  disabled={!activeSession}
                                  onClick={() => setTransferStudent(student)}
                                >
                                  {transferLabel}
                                </Button>
                              </Stack>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {!studentsData?.items.length && (
                        <TableRow>
                          <TableCell colSpan={4}>
                            <Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>
                              {search.trim() || classFilter
                                ? "No students match your current search or class filter."
                                : "No active students enrolled in this branch yet."}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
                {studentsData && (
                  <TablePagination
                    component="div"
                    count={studentsData.total}
                    page={studentsData.page - 1}
                    rowsPerPage={studentsData.pageSize}
                    rowsPerPageOptions={Array.from(new Set([5, 10, 25, 50, studentsData.pageSize])).sort((a, b) => a - b)}
                    onPageChange={(_, index) => setPage(index + 1)}
                    onRowsPerPageChange={(event) => {
                      setPage(1);
                      setPageSize(Number(event.target.value));
                    }}
                  />
                )}
              </Paper>
            )}
          </Paper>
        </Stack>
      )}

      {branch && addOpen && (
        <EnrollStudentDialog
          open={addOpen}
          branchId={branchId}
          isSchool={isSchool}
          activeSession={activeSession}
          classes={classes}
          initialClassId={classFilter || searchParams.get("classId") || ""}
          onClose={() => setAddOpen(false)}
          onEnrolled={(message) => {
            setAddOpen(false);
            setNotice(message);
            reloadStudents();
          }}
        />
      )}

      {branch && transferStudent && (
        <TransferStudentDialog
          key={transferStudent.id}
          open={Boolean(transferStudent)}
          branchId={branchId}
          isSchool={isSchool}
          activeSession={activeSession}
          student={transferStudent}
          classes={classes}
          onClose={() => setTransferStudent(null)}
          onSaved={(message) => {
            setTransferStudent(null);
            setNotice(message);
            reloadStudents();
          }}
        />
      )}

      <Dialog open={Boolean(detailStudent)} onClose={() => setDetailStudent(null)} fullWidth maxWidth="xs" aria-labelledby="student-quick-details-title">
        <DialogTitle id="student-quick-details-title">
          {detailStudent ? formatPersonName(detailStudent) : "Student details"}
        </DialogTitle>
        <DialogContent dividers>
          {detailStudent && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="caption" color="text.secondary">ENROLMENT NUMBER</Typography>
                <Typography fontWeight={700}>{detailStudent.enrollmentNumber}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">CLASS &amp; {isSchool ? "SECTION" : "BATCH"}</Typography>
                <Typography>
                  {detailStudent.className} · {isSchool ? (detailStudent.sectionCode ? `Section ${detailStudent.sectionCode}` : "No section") : (detailStudent.batchName || "No batch")}
                </Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">EMAIL</Typography>
                <Typography sx={{ overflowWrap: "anywhere" }}>{detailStudent.emailId || "Not provided"}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">PHONE</Typography>
                <Typography>{detailStudent.phoneNumber || "Not provided"}</Typography>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDetailStudent(null)}>Close</Button>
          {detailStudent && activeSession && (
            <Button
              variant="contained"
              onClick={() => {
                const target = detailStudent;
                setDetailStudent(null);
                setTransferStudent(target);
              }}
            >
              {transferLabel}
            </Button>
          )}
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
    </BranchWorkspace>
  );
}
