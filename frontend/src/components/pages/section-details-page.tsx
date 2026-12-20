"use client";

import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { Alert, Breadcrumbs, CircularProgress, Link as MuiLink, Paper, Tab, Tabs, Typography } from "@mui/material";
import Link from "next/link";
import { BranchWorkspace } from "@/components/layout/branch-workspace";
import { PageHeader } from "@/components/common/page-header";
import { BatchSubjects, SectionSubjects, type ClassSection } from "@/components/branch/section-management";
import { useActiveContextQuery } from "@/lib/active-context";
import { extractErrorMessage, readApi } from "@/lib/api";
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
  const [section, setSection] = useState<ClassSection | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    readApi<ClassSection[]>(`organisations/branches/${branchId}/class-sections?classId=${encodeURIComponent(classId)}`, 30_000)
      .then(rows => {
        if (!active) return;
        const match = rows.find(row => row.id === sectionId);
        if (match) setSection(match);
        else setError("Section not found in this class.");
      })
      .catch((reason: unknown) => { if (active) setError(extractErrorMessage(reason, "Could not load section.")); });
    return () => { active = false; };
  }, [orgId, branchId, classId, sectionId]);

  return <BranchWorkspace>
    <SectionHeader classId={classId} sectionId={sectionId} name={section && `Section ${section.sectionCode}` || undefined} tab="subjects" />
    {error ? <Alert severity="error">{error}</Alert> : section ? (
      <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
        <SectionSubjects orgId={orgId} branchId={branchId} section={section} />
      </Paper>
    ) : <CircularProgress size={24} aria-label="Loading section" />}
  </BranchWorkspace>;
}

interface BatchDetailsProps { orgId: string; branchId: string; classId: string; batchId: string }

export function BatchDetailsPage({ orgId, branchId, classId, batchId }: BatchDetailsProps): ReactElement {
  const [batch, setBatch] = useState<ClassBatch | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function load(): Promise<void> {
      try {
        const sessions = await readApi<AcademicSession[]>("organisations/academic-sessions", 30_000);
        const current = sessions.find(item => item.status === 1);
        if (!active) return;
        if (!current) {
          setError("An active academic year is required to manage batch subjects and timings.");
          return;
        }
        const rows = await readApi<ClassBatch[]>(
          `organisations/branches/${branchId}/${current.id}/class-batches?classId=${encodeURIComponent(classId)}`,
          30_000,
        );
        if (!active) return;
        const match = rows.find(row => row.id === batchId);
        if (match) setBatch(match);
        else setError("Batch not found in this class.");
      } catch (reason: unknown) {
        if (active) setError(extractErrorMessage(reason, "Could not load batch."));
      }
    }
    void load();
    return () => { active = false; };
  }, [orgId, branchId, classId, batchId]);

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
