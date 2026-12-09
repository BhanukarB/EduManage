"use client";

import { PanelLoading } from "@/components/common/panel-loading";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Breadcrumbs, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link as MuiLink, List, ListItem, ListItemButton, ListItemText, Paper, Snackbar, Stack, TextField, Typography } from "@mui/material";
import ChevronRightOutlined from "@mui/icons-material/ChevronRightOutlined";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { api, extractErrorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { useActiveContextQuery } from "@/lib/active-context";
import type { BranchClass } from "@/types/domain";

export function BranchClassesPage({ orgId, branchId }: { orgId: string; branchId: string }): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contextQuery = useActiveContextQuery();
  const { data: classes, setData: setClasses, loading, error: loadError } = useApi<BranchClass[]>(
    `organisations/branches/${branchId}/classes`,
    { maxAgeMs: 30_000, fallbackError: "Could not load classes." },
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(searchParams.get("action") === "add");
  const [editing, setEditing] = useState<BranchClass | null>(null);
  const [form, setForm] = useState({ className: "", classCode: "", description: "" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const error = saveError ?? loadError;

  const openDialog = (item?: BranchClass) => {
    setEditing(item ?? null);
    setForm({ className: item?.className ?? "", classCode: item?.classCode ?? "", description: item?.description ?? "" });
    setDialogOpen(true);
  };
  const save = async () => {
    setSaving(true); setSaveError(null);
    try {
      const path = editing ? `organisations/branches/${branchId}/classes/update/${editing.id}` : `organisations/branches/${branchId}/classes/create`;
      const item = await api<BranchClass>(path, { method: editing ? "PUT" : "POST", body: JSON.stringify({ ...form, orgId, branchId, description: form.description || null }) });
      setClasses((current) => editing ? (current ?? []).map((row) => row.id === item.id ? item : row) : [...(current ?? []), item]);
      setDialogOpen(false);
      if (editing) {
        setNotice("Class updated.");
      } else {
        const params = new URLSearchParams(contextQuery.startsWith("?") ? contextQuery.slice(1) : contextQuery);
        params.set("setup", "1");
        router.push(`/classes/${encodeURIComponent(item.id)}?${params.toString()}`);
      }
    } catch (reason) { setSaveError(extractErrorMessage(reason, "Could not save class.")); }
    finally { setSaving(false); }
  };

  return <BranchWorkspace>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
        <MuiLink component={Link} href={`/dashboard${contextQuery}`} underline="hover" color="inherit">Home</MuiLink>
        <Typography color="text.primary">Classes</Typography>
      </Breadcrumbs>
      <PageHeader title="Classes" subtitle="Select a class to manage sections, batches, students, subjects, and syllabus" action={<Button variant="contained" disabled={loading} onClick={() => openDialog()}>Add class</Button>} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Paper variant="outlined" sx={{ borderRadius: "12px", px: { xs: 1, md: 2 } }}>
        {loading ? <PanelLoading padding={8} /> : classes?.length ? <List disablePadding>{classes.map((item) => <ListItem key={item.id} divider disablePadding><Stack direction="row" alignItems="center" sx={{ width: "100%", pr: 1 }}><ListItemButton component={Link} href={`/classes/${encodeURIComponent(item.id)}${contextQuery}`}><ListItemText primary={<Typography fontWeight={600}>{item.className}</Typography>} secondary={item.description ? `${item.description} · Code: ${item.classCode}` : `Code: ${item.classCode}`} /><ChevronRightOutlined color="action" /></ListItemButton><Button size="small" onClick={() => openDialog(item)}>Edit</Button></Stack></ListItem>)}</List> : <Typography color="text.secondary" sx={{ py: 5, textAlign: "center" }}>No classes are linked to this branch yet. Click &ldquo;Add class&rdquo; to get started.</Typography>}
      </Paper>
    <Dialog open={dialogOpen} onClose={() => !saving && setDialogOpen(false)} fullWidth maxWidth="sm"><DialogTitle>{editing ? "Update class" : "Create class"}</DialogTitle><DialogContent><Stack spacing={2} sx={{ pt: 1 }}><TextField required label="Class name" value={form.className} onChange={(event) => setForm({ ...form, className: event.target.value })} /><TextField required label="Class code" value={form.classCode} onChange={(event) => setForm({ ...form, classCode: event.target.value })} /><TextField multiline minRows={2} label="Description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Stack></DialogContent><DialogActions><Button onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button><Button variant="contained" onClick={() => void save()} disabled={saving || !form.className.trim() || !form.classCode.trim()}>{editing ? "Save changes" : "Create class"}</Button></DialogActions></Dialog>
    <Snackbar open={Boolean(notice)} autoHideDuration={3500} onClose={() => setNotice("")} message={notice} />
  </BranchWorkspace>;
}
