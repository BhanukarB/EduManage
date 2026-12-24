"use client";

import type { ReactElement, ReactNode } from "react";
import { Alert, Breadcrumbs, CircularProgress, Link as MuiLink, Paper, Tab, Tabs, Typography } from "@mui/material";
import Link from "next/link";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { BatchSubjects, SectionSubjects, type ClassSection } from "@/components/branch/section-management";
import { useActiveContextQuery } from "@/lib/active-context";
import { useApi } from "@/lib/use-api";
import type { AcademicSession, ClassBatch } from "@/types/domain";

interface SectionHeaderProps {
  classId: string;
  sectionId: string;
  groupType?: "sections" | "batches";
  name?: string;
  tab: "subjects" | "students";
  action?: ReactNode;
}

export function SectionHeader({ classId, sectionId, groupType = "sections", name, tab, action }: SectionHeaderProps): ReactElement {
  const query = useActiveContextQuery();
  const classPath = `/classes/${classId}`;
  const groupPath = `${classPath}/${groupType}/${sectionId}`;
  const fallbackLabel = groupType === "batches" ? "Batch" : "Section";
  return <>
    <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 3 }}>
      <MuiLink component={Link} href={`/dashboard${query}`}>Home</MuiLink>
      <MuiLink component={Link} href={`/classes${query}`}>Classes</MuiLink>
      <MuiLink component={Link} href={`${classPath}${query}`}>Class details</MuiLink>
      <Typography color="text.primary">{name ?? fallbackLabel}</Typography>
    </Breadcrumbs>
    <PageHeader title={name ?? fallbackLabel} action={action} />
    <Tabs aria-label={`${fallbackLabel} details`} value={tab} sx={{ borderBottom: 1, borderColor: "divider", mb: 2 }}>
      <Tab component={Link} href={`${groupPath}${query}`} label="Subjects & Timings" value="subjects" />
      <Tab component={Link} href={`${groupPath}/students${query}`} label="Students" value="students" />
    </Tabs>
  </>;
}

interface SectionDetailsProps { orgId: string; branchId: string; classId: string; sectionId: string }

export function SectionDetailsPage({ orgId, branchId, classId, sectionId }: SectionDetailsProps): ReactElement {
  const { data: rows, loading, error } = useApi<ClassSection[]>(
    `organisations/branches/${branchId}/class-sections?classId=${encodeURIComponent(classId)}`,
    { maxAgeMs: 30_000, fallbackError: "Could not load section." },
  );
  const section = rows?.find((row) => row.id === sectionId) ?? null;
  const resolvedError = error ?? (!loading && rows && !section ? "Section not found in this class." : "");

  return <BranchWorkspace>
    <SectionHeader classId={classId} sectionId={sectionId} name={section && `Section ${section.sectionCode}` || undefined} tab="subjects" />
    {resolvedError ? <Alert severity="error">{resolvedError}</Alert> : section ? (
      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <SectionSubjects orgId={orgId} branchId={branchId} section={section} />
      </Paper>
    ) : <CircularProgress size={24} aria-label="Loading section" />}
  </BranchWorkspace>;
}

interface BatchDetailsProps { orgId: string; branchId: string; classId: string; batchId: string }

export function BatchDetailsPage({ orgId, branchId, classId, batchId }: BatchDetailsProps): ReactElement {
  const sessionsState = useApi<AcademicSession[]>("organisations/academic-sessions", {
    maxAgeMs: 30_000,
    fallbackError: "Could not load batch.",
  });
  const activeSession = sessionsState.data?.find((item) => item.status === 1) ?? null;
  const batchesState = useApi<ClassBatch[]>(
    activeSession
      ? `organisations/branches/${branchId}/${activeSession.id}/class-batches?classId=${encodeURIComponent(classId)}`
      : null,
    { maxAgeMs: 30_000, fallbackError: "Could not load batch." },
  );
  const batch = batchesState.data?.find((row) => row.id === batchId) ?? null;
  const error =
    sessionsState.error ??
    (!sessionsState.loading && sessionsState.data && !activeSession
      ? "An active academic year is required to manage batch subjects and timings."
      : null) ??
    batchesState.error ??
    (!batchesState.loading && batchesState.data && !batch ? "Batch not found in this class." : null);

  const batchLabel = batch ? (batch.batchName?.trim() || batch.batchCode) : undefined;

  return <BranchWorkspace>
    <SectionHeader classId={classId} sectionId={batchId} groupType="batches" name={batchLabel} tab="subjects" />
    {error ? <Alert severity="error">{error}</Alert> : batch ? (
      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <BatchSubjects orgId={orgId} branchId={branchId} batch={batch} />
      </Paper>
    ) : <CircularProgress size={24} aria-label="Loading batch" />}
  </BranchWorkspace>;
}
