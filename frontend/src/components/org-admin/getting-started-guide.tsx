"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import {
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import CheckCircleOutline from "@mui/icons-material/CheckCircleOutline";
import CloseOutlined from "@mui/icons-material/CloseOutlined";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import { withQueryParam } from "@/lib/active-context";
import type { Organisation } from "@/types/domain";

interface GettingStartedGuideProps {
  organisation: Organisation & { branchCount: number; staffCount: number };
  contextQuery: string;
  onDismiss: () => void;
  onEditOrganisation: () => void;
  onAddBranch: () => void;
  onAppointManager: () => void;
}

interface GuideStep {
  id: string;
  title: string;
  description: string;
  actionLabel: string;
  verifiedDone?: boolean;
  href?: string;
  onClick?: () => void;
}

export function GettingStartedGuide({
  organisation,
  contextQuery,
  onDismiss,
  onEditOrganisation,
  onAddBranch,
  onAppointManager,
}: GettingStartedGuideProps): ReactElement {
  const orgDetailsComplete = Boolean(
    organisation.name.trim() &&
    organisation.emailId.trim() &&
    (organisation.phoneNumber?.trim() || organisation.tagline?.trim() || organisation.logo),
  );
  const hasBranch = organisation.branchCount > 0;

  const steps: GuideStep[] = [
    {
      id: "org-details",
      title: "1. Complete organisation details",
      description: "Add your institute logo, tagline, and contact details.",
      actionLabel: orgDetailsComplete ? "Review details" : "Edit details",
      verifiedDone: orgDetailsComplete,
      onClick: onEditOrganisation,
    },
    {
      id: "academic-year",
      title: "2. Create an academic year",
      description: "Set up your current academic year for classes and admissions.",
      actionLabel: "Add Academic Year",
      href: `/academic-sessions${withQueryParam(contextQuery, "action", "add")}`,
    },
    {
      id: "first-branch",
      title: "3. Add your first branch",
      description: "Create a campus or centre so staff and classes can be organised.",
      actionLabel: hasBranch ? "Add another branch" : "Add Branch",
      verifiedDone: hasBranch,
      onClick: onAddBranch,
    },
    {
      id: "branch-manager",
      title: "4. Appoint a branch manager",
      description: "Assign someone to run day-to-day branch classes, teachers, and students.",
      actionLabel: "Appoint Branch Manager",
      onClick: onAppointManager,
    },
    {
      id: "subjects",
      title: "5. Create subjects",
      description: "Build your institute's subject list for branches to offer.",
      actionLabel: "Add Subject",
      href: `/subjects${withQueryParam(contextQuery, "action", "add")}`,
    },
    {
      id: "website",
      title: "6. Create your institute website",
      description: "Publish a public page with photos, announcements, and contact info.",
      actionLabel: "Manage Website",
      href: `/org-page${contextQuery}`,
    },
  ];

  return (
    <Paper
      variant="outlined"
      sx={{
        p: { xs: 2, md: 3 },
        borderRadius: "12px",
        borderColor: "primary.light",
        bgcolor: "background.paper",
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h6" fontWeight={700}>
            Getting Started
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Recommended steps to set up {organisation.name} on EdBook.
          </Typography>
        </Box>
        <Button
          size="small"
          variant="text"
          startIcon={<CloseOutlined />}
          onClick={onDismiss}
          sx={{ flexShrink: 0, textTransform: "none" }}
        >
          Dismiss
        </Button>
      </Stack>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 1.5 }}>
        {steps.map((step) => (
          <Paper
            key={step.id}
            variant="outlined"
            sx={{
              p: 1.75,
              borderRadius: "10px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 1.25,
            }}
          >
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <Typography variant="subtitle2" fontWeight={700}>
                  {step.title}
                </Typography>
                {step.verifiedDone && (
                  <Chip
                    size="small"
                    icon={<CheckCircleOutline />}
                    label="Done"
                    color="success"
                    variant="outlined"
                  />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {step.description}
              </Typography>
            </Box>
            <Box>
              {step.href ? (
                <Button
                  size="small"
                  component={Link}
                  href={step.href}
                  variant={step.verifiedDone ? "text" : "outlined"}
                  endIcon={<ArrowForwardOutlined />}
                  sx={{ textTransform: "none" }}
                >
                  {step.actionLabel}
                </Button>
              ) : (
                <Button
                  size="small"
                  variant={step.verifiedDone ? "text" : "outlined"}
                  endIcon={<ArrowForwardOutlined />}
                  onClick={step.onClick}
                  sx={{ textTransform: "none" }}
                >
                  {step.actionLabel}
                </Button>
              )}
            </Box>
          </Paper>
        ))}
      </Box>
    </Paper>
  );
}
