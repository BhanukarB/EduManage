"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Box, Breadcrumbs, Button, Link as MuiLink, MenuItem, Paper, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography } from "@mui/material";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { BranchClassSyllabusTab } from "./branch-class-syllabus-tab";
import { useActiveContextQuery } from "@/lib/active-context";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import type { BranchClass, Subject } from "@/types/domain";

export function BranchSubjectsPage({ orgId, branchId }: { orgId: string; branchId: string }): ReactElement {
  const contextQuery = useActiveContextQuery();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"subjects" | "syllabus">(
    searchParams.get("tab") === "syllabus" ? "syllabus" : "subjects",
  );
  const path = "organisations/subjects";
  const catalogueQuery = useApi<Subject[]>(path, { maxAgeMs: 30_000, fallbackError: "Could not load subjects." });
  const assignedQuery = useApi<Subject[]>(`${path}?branchId=${branchId}`, { maxAgeMs: 30_000, fallbackError: "Could not load subjects." });
  const classesQuery = useApi<BranchClass[]>(
    activeTab === "syllabus" ? `organisations/branches/${branchId}/classes` : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load classes." },
  );
  const data = catalogueQuery.data && assignedQuery.data ? { catalogue: catalogueQuery.data, assigned: assignedQuery.data } : null;
  const [selected, setSelected] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const error = formError || catalogueQuery.error || assignedQuery.error || "";

  const assignedIds = new Set(data?.assigned.map((subject) => subject.id));
  const available = data?.catalogue.filter((subject) => !assignedIds.has(subject.id)) ?? [];
  const classes = classesQuery.data ?? [];
  const effectiveClassId = selectedClassId || classes[0]?.id || "";
  const selectedClass = classes.find((item) => item.id === effectiveClassId);

  async function assignSubject(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!data || saving) return;
    const subject = available.find((item) => item.id === selected);
    setNotice("");
    if (!subject) {
      setFormError("Select an available subject first.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      await api<void>(`organisations/branches/${branchId}/subjects`, {
        method: "POST", body: JSON.stringify({ subjectId: subject.id }),
      });
      assignedQuery.setData((current) => [...(current ?? []), subject].sort((a, b) => a.subjectName.localeCompare(b.subjectName)));
      setSelected("");
      setNotice(`${subject.subjectName} added to your branch.`);
    } catch (reason) {
      setFormError(extractErrorMessage(reason, "Could not add this subject."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <BranchWorkspace>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
        <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">
          Home
        </MuiLink>
        <Typography color="text.primary">Subjects &amp; Syllabus</Typography>
      </Breadcrumbs>

      <PageHeader
        title="Subjects & Syllabus"
        subtitle="Choose which subjects are offered at this branch and manage class syllabi"
      />

      <Box sx={{ borderBottom: 1, borderColor: "divider", mb: 3 }}>
        <Tabs
          value={activeTab}
          onChange={(_, nextTab: "subjects" | "syllabus") => setActiveTab(nextTab)}
          aria-label="Subjects and syllabus sections"
        >
          <Tab label="Subjects Offered at Branch" value="subjects" />
          <Tab label="Manage Syllabus" value="syllabus" />
        </Tabs>
      </Box>

      {activeTab === "subjects" ? (
        <Stack spacing={2.5}>
          {error && <Alert severity="error">{error}</Alert>}
          {notice && <Alert severity="success">{notice}</Alert>}
          {!data && !error && <PanelLoading />}
          {data && <>
            <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
              <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 0.5 }}>
                Add from Available Subjects
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                A subject must be offered at this branch before it can be taught in a class or section.
              </Typography>
              {available.length ? (
                <Stack component="form" onSubmit={assignSubject} direction={{ xs: "column", sm: "row" }} spacing={2}>
                  <TextField select fullWidth size="small" label="Available subject" value={selected} disabled={saving}
                    onChange={(event) => { setSelected(event.target.value); setFormError(""); setNotice(""); }}>
                    {available.map((subject) => <MenuItem key={subject.id} value={subject.id}>
                      {subject.subjectName} ({subject.subjectCode})
                    </MenuItem>)}
                  </TextField>
                  <Button variant="contained" type="submit" disabled={saving} sx={{ flexShrink: 0 }}>
                    {saving ? "Adding…" : "Offer at branch"}
                  </Button>
                </Stack>
              ) : (
                <Typography color="text.secondary">
                  {data.catalogue.length ? "All available organisation subjects are already offered at this branch." : "Your organisation has no subjects created yet."}
                </Typography>
              )}
            </Paper>
            <Paper component="section" variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
              <Typography id="branch-subjects-heading" component="h2" variant="h6" fontWeight={700} sx={{ px: 2.5, py: 2 }}>
                Subjects Offered at This Branch ({data.assigned.length})
              </Typography>
              {data.assigned.length ? (
                <TableContainer>
                  <Table className="mobile-records" aria-labelledby="branch-subjects-heading" sx={{
                    "& .MuiTableCell-root": { overflowWrap: "anywhere", verticalAlign: "top", px: { xs: 1.5, sm: 2.5 } },
                    "& thead th": { bgcolor: "action.hover", fontWeight: 700 },
                    "& tbody tr + tr > *": { borderTop: 1, borderColor: "divider" },
                    "& tbody tr:last-child > *": { borderBottom: 0 },
                  }}>
                    <TableHead>
                      <TableRow>
                        <TableCell scope="col">Subject name</TableCell>
                        <TableCell scope="col">Code</TableCell>
                        <TableCell scope="col">Description</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {data.assigned.map((subject) => (
                        <TableRow key={subject.id}>
                          <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>
                            {subject.subjectName}
                          </TableCell>
                          <TableCell data-label="Code">{subject.subjectCode}</TableCell>
                          <TableCell data-label="Description" sx={{ whiteSpace: "pre-line" }}>{subject.description?.trim() || "No description"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : <Typography color="text.secondary" sx={{ px: 2.5, pb: 3 }}>No subjects offered at this branch yet.</Typography>}
            </Paper>
          </>}
        </Stack>
      ) : (
        <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 }, borderRadius: "12px" }}>
          {classesQuery.error && <Alert severity="error" sx={{ mb: 2 }}>{classesQuery.error}</Alert>}
          {classesQuery.loading ? (
            <PanelLoading padding={6} />
          ) : classes.length === 0 ? (
            <Alert
              severity="info"
              action={
                <Button component={Link} href={`/classes${contextQuery}`} color="inherit" size="small">
                  Go to Classes
                </Button>
              }
            >
              Create a class first before managing syllabus topics.
            </Alert>
          ) : (
            <Stack spacing={3}>
              <TextField
                select
                size="small"
                label="Class"
                value={effectiveClassId}
                onChange={(event) => setSelectedClassId(event.target.value)}
                sx={{ maxWidth: 320 }}
              >
                {classes.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.className} ({item.classCode})
                  </MenuItem>
                ))}
              </TextField>
              {effectiveClassId && (
                <BranchClassSyllabusTab
                  key={effectiveClassId}
                  orgId={orgId}
                  branchId={branchId}
                  classId={effectiveClassId}
                  className={selectedClass?.className}
                  onSaved={(message) => setNotice(message)}
                />
              )}
            </Stack>
          )}
        </Paper>
      )}

      <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
    </BranchWorkspace>
  );
}
