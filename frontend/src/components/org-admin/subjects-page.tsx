"use client";

import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import { useSearchParams } from "next/navigation";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  InputAdornment,
  List,
  ListItem,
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
  useMediaQuery,
  useTheme,
} from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import SearchOutlined from "@mui/icons-material/SearchOutlined";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import type { Subject } from "@/types/domain";

export function SubjectsPage({}: { orgId: string }): ReactElement {
  const searchParams = useSearchParams();
  const mobile = useMediaQuery(useTheme().breakpoints.down("sm"));
  const path = "organisations/subjects";
  const { data: subjects, setData: setSubjects, error: loadError } = useApi<Subject[]>(path, {
    fallbackError: "Could not load subjects.",
  });
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [open, setOpen] = useState(false);
  const [actionDismissed, setActionDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const effectiveOpen = open || (!actionDismissed && Boolean(subjects) && searchParams.get("action") === "add");

  const filteredSubjects = useMemo(() => {
    if (!subjects) return [];
    const q = search.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.subjectName.toLowerCase().includes(q) ||
        s.subjectCode.toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q),
    );
  }, [subjects, search]);

  const pagedSubjects = filteredSubjects.slice(page * size, (page + 1) * size);

  async function createSubject(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving || !subjects) return;
    const fields = new FormData(event.currentTarget);
    const subjectName = String(fields.get("name") ?? "").trim();
    const subjectCode = String(fields.get("code") ?? "").trim();
    const description = String(fields.get("description") ?? "").trim();
    if (!subjectName || !subjectCode) {
      setFormError("Enter a subject name and code.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const created = await api<Subject>(`${path}/create`, {
        method: "POST",
        body: JSON.stringify({ subjectName, subjectCode, description: description || null }),
      });
      const updated = [...subjects, created].sort((a, b) => a.subjectName.localeCompare(b.subjectName));
      setSubjects(updated);
      setSearch("");
      setPage(Math.floor(updated.findIndex((subject) => subject.id === created.id) / size));
      setOpen(false);
      setActionDismissed(true);
      setNotice(`${created.subjectName} added.`);
    } catch (error) {
      setFormError(extractErrorMessage(error, "Could not create the subject."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="main" sx={{ maxWidth: 1360, mx: "auto", p: { xs: 2, md: 5 } }}>
      <PageHeader
        title="Subjects"
        subtitle="Subjects created here become available for branch managers to offer at their branches."
        action={
          <Button
            variant="contained"
            startIcon={<AddOutlined />}
            disabled={!subjects}
            onClick={() => {
              setFormError("");
              setNotice("");
              setOpen(true);
            }}
          >
            Add Subject
          </Button>
        }
      />

      {notice && (
        <Alert severity="success" onClose={() => setNotice("")} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      {loadError ? (
        <Alert severity="error">{loadError}</Alert>
      ) : !subjects ? (
        <PanelLoading />
      ) : (
        <Paper variant="outlined" sx={{ borderRadius: "12px", p: { xs: 2, md: 3 } }}>
          {subjects.length > 0 && (
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "stretch", sm: "center" }}
              spacing={1.5}
              sx={{ mb: 2 }}
            >
              <Typography variant="body2" color="text.secondary">
                {filteredSubjects.length} {filteredSubjects.length === 1 ? "subject" : "subjects"}
              </Typography>
              <TextField
                size="small"
                placeholder="Search subjects…"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchOutlined fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
                sx={{ minWidth: { sm: 240 } }}
              />
            </Stack>
          )}

          {filteredSubjects.length === 0 ? (
            <Typography color="text.secondary" sx={{ py: 4, textAlign: "center" }}>
              {search.trim() ? "No subjects match your search." : "No subjects added yet."}
            </Typography>
          ) : mobile ? (
            <List disablePadding sx={{ display: "grid", gap: 1.5 }}>
              {pagedSubjects.map((subject) => (
                <ListItem key={subject.id} disablePadding>
                  <Paper variant="outlined" sx={{ width: "100%", p: 2, borderRadius: "10px" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                      <Typography variant="subtitle1" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>
                        {subject.subjectName}
                      </Typography>
                      <Chip size="small" label={subject.subjectCode} variant="outlined" sx={{ flexShrink: 0 }} />
                    </Stack>
                    {subject.description && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, overflowWrap: "anywhere" }}>
                        {subject.description}
                      </Typography>
                    )}
                  </Paper>
                </ListItem>
              ))}
            </List>
          ) : (
            <TableContainer sx={{ border: "1px solid", borderColor: "grey.300", borderRadius: 2 }}>
              <Table aria-label="Subjects">
                <TableHead
                  sx={{
                    bgcolor: "action.hover",
                    "& th": { fontWeight: 700, borderBottom: "1px solid", borderColor: "grey.300" },
                  }}
                >
                  <TableRow>
                    <TableCell scope="col">Subject name</TableCell>
                    <TableCell scope="col">Code</TableCell>
                    <TableCell scope="col">Description</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedSubjects.map((subject) => (
                    <TableRow
                      key={subject.id}
                      sx={{
                        overflowWrap: "anywhere",
                        "& > td": { py: 1.5, borderBottom: "1px solid", borderColor: "grey.300" },
                        "&:last-child > td": { borderBottom: 0 },
                      }}
                    >
                      <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>
                        {subject.subjectName}
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={subject.subjectCode} variant="outlined" />
                      </TableCell>
                      <TableCell sx={{ color: "text.secondary" }}>{subject.description || "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}

          <TablePagination
            component="div"
            count={filteredSubjects.length}
            page={page}
            rowsPerPage={size}
            rowsPerPageOptions={[5, 10, 25]}
            onPageChange={(_, next) => setPage(next)}
            onRowsPerPageChange={(event) => {
              setSize(Number(event.target.value));
              setPage(0);
            }}
          />
        </Paper>
      )}

      <Dialog
        open={effectiveOpen}
        onClose={() => {
          if (!saving) {
            setOpen(false);
            setActionDismissed(true);
          }
        }}
        fullWidth
        maxWidth="sm"
        aria-labelledby="create-subject-title"
      >
        <Box component="form" onSubmit={createSubject}>
          <DialogTitle id="create-subject-title">Add Subject</DialogTitle>
          <DialogContent dividers>
            <DialogContentText sx={{ mb: 2 }}>
              Add a subject to your institute&apos;s catalogue. Branch managers can then offer it in their branches.
            </DialogContentText>
            <Stack spacing={2}>
              {formError && <Alert severity="error">{formError}</Alert>}
              <TextField
                label="Subject name"
                name="name"
                placeholder="e.g. Mathematics"
                required
                slotProps={{ htmlInput: { maxLength: 255 } }}
              />
              <TextField
                label="Subject code"
                name="code"
                placeholder="e.g. MATH-101"
                required
                slotProps={{ htmlInput: { maxLength: 255 } }}
              />
              <TextField label="Description (optional)" name="description" multiline minRows={2} />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button disabled={saving} onClick={() => { setOpen(false); setActionDismissed(true); }}>
              Cancel
            </Button>
            <Button disabled={saving} variant="contained" type="submit">
              {saving ? "Adding…" : "Add Subject"}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
