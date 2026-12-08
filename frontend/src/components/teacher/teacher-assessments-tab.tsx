"use client";

import { useState, type ReactElement } from "react";
import { Alert, Button, MenuItem, Stack, TextField } from "@mui/material";
import AddOutlined from "@mui/icons-material/AddOutlined";
import { CreateAssessmentDialog } from "@/components/teacher/create-assessment-dialog";
import { SharedPracticeSetsPanel } from "@/components/teacher/shared-practice-sets-panel";

export interface TeacherAssessmentSubjectOption {
  subjectId: string;
  subjectName: string;
}

export function TeacherAssessmentsTab({
  branchId,
  classId,
  groupType,
  groupId,
  academicSessionId,
  subjectId,
  subjects,
  onSubjectChange,
  initialAction,
}: {
  branchId: string;
  classId: string;
  groupType?: "sections" | "batches";
  groupId?: string;
  academicSessionId?: string;
  subjectId?: string;
  subjects?: TeacherAssessmentSubjectOption[];
  onSubjectChange?: (subjectId: string) => void;
  initialAction?: "create" | null;
}): ReactElement {
  const activeSubjectId = subjectId ?? subjects?.[0]?.subjectId ?? null;
  const [createOpen, setCreateOpen] = useState(initialAction === "create" && Boolean(activeSubjectId));
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <Stack spacing={2}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        alignItems={{ xs: "stretch", sm: "center" }}
        justifyContent="space-between"
      >
        {subjects && subjects.length > 1 && activeSubjectId ? (
          <TextField
            select
            label="Subject"
            size="small"
            value={activeSubjectId}
            onChange={(event) => onSubjectChange?.(event.target.value)}
            sx={{ minWidth: { xs: "100%", sm: 200 } }}
          >
            {subjects.map((subject) => (
              <MenuItem key={subject.subjectId} value={subject.subjectId}>
                {subject.subjectName}
              </MenuItem>
            ))}
          </TextField>
        ) : (
          <span />
        )}

        <Button
          variant="contained"
          startIcon={<AddOutlined />}
          disabled={!activeSubjectId}
          onClick={() => setCreateOpen(true)}
        >
          Create Test
        </Button>
      </Stack>

      {notice && (
        <Alert severity="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <SharedPracticeSetsPanel
        branchId={branchId}
        classId={classId}
        subjectId={activeSubjectId ?? undefined}
        academicSessionId={academicSessionId}
        groupType={groupType}
        groupId={groupId}
        refreshKey={refreshKey}
        mode="assessments"
        onCreateClick={activeSubjectId ? () => setCreateOpen(true) : undefined}
      />

      {activeSubjectId && createOpen && (
        <CreateAssessmentDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          branchId={branchId}
          classId={classId}
          subjectId={activeSubjectId}
          academicSessionId={academicSessionId}
          defaultGroupType={groupType}
          defaultGroupId={groupId}
          onSuccess={(created, published) => {
            setCreateOpen(false);
            setRefreshKey((k) => k + 1);
            const targetNames = created.targets
              .map((t) => `${t.groupType === "sections" ? "Section" : "Batch"} ${t.groupName}`)
              .join(", ");
            setNotice(
              published
                ? `Created and published "${created.assessmentName}" (${created.questionCount} questions) to ${targetNames || "selected group(s)"}.`
                : `Saved draft "${created.assessmentName}" (${created.questionCount} questions).`,
            );
          }}
        />
      )}
    </Stack>
  );
}
