import type { ReactElement } from "react";
import { Chip } from "@mui/material";
import { statusLabel } from "@/lib/formatters";

type AssessmentStatusLabel = "draft" | "published" | "closed" | "archived";

const ASSESSMENT_STATUS_META: Record<
  AssessmentStatusLabel,
  { label: string; color: "success" | "default" | "warning" }
> = {
  published: { label: "Published", color: "success" },
  closed: { label: "Closed", color: "default" },
  archived: { label: "Archived", color: "default" },
  draft: { label: "Draft", color: "warning" },
};

export function StatusChip({ status }: { status: number | AssessmentStatusLabel }): ReactElement {
  if (typeof status === "string") {
    const meta = ASSESSMENT_STATUS_META[status] ?? ASSESSMENT_STATUS_META.draft;
    return <Chip size="small" label={meta.label} color={meta.color} />;
  }
  const active = status === 1;
  return <Chip size="small" label={statusLabel(status)} color={active ? "success" : "default"} />;
}
