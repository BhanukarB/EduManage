"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Alert,
  Avatar,
  Box,
  ButtonBase,
  Chip,
  Collapse,
  Divider,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import ChevronRightOutlined from "@mui/icons-material/ChevronRightOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { orgTypeLabel } from "@/lib/formatters";
import { useApi } from "@/lib/use-api";
import type {
  StudentClassesResponse,
  StudentDashboard as StudentDashboardData,
} from "@/types/domain";

function formatAddress(address?: Record<string, unknown> | null): string {
  if (!address) return "Not provided";
  const parts = Object.values(address)
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "Not provided";
}

function formatSessionDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function statusLabel(status: number): string {
  if (status === 1) return "Active";
  if (status === 0) return "Inactive";
  return "Archived";
}

function buildMyClassesHref(searchParams: ReturnType<typeof useSearchParams>, orgId: string, branchId: string): string {
  const params = new URLSearchParams();
  const role = searchParams.get("role");
  if (role) params.set("role", role);
  params.set("org", searchParams.get("org") || orgId);
  params.set("branch", searchParams.get("branch") || branchId);
  return `/my-classes?${params.toString()}`;
}

export function StudentDashboard({
  orgId,
  branchId,
  branchName,
}: {
  orgId: string;
  branchId: string;
  branchName: string | null;
}): ReactElement {
  const searchParams = useSearchParams();
  const [branchExpanded, setBranchExpanded] = useState(false);

  const { data, error } = useApi<StudentDashboardData>(
    `organisations/branches/${branchId}/student-dashboard`,
    { fallbackError: "Could not load student dashboard details." },
  );
  const { data: classesData, error: classesError } = useApi<StudentClassesResponse>(
    `organisations/branches/${branchId}/student-classes`,
    { fallbackError: "Could not load your classes." },
  );

  const myClassesHref = buildMyClassesHref(searchParams, orgId, branchId);
  const subtitle = data
    ? `${data.organisation.name} · ${data.branch.branchName}`
    : branchName ?? "Your student workspace";

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1160, mx: "auto", p: { xs: 2, sm: 3, md: 4 } }}>
      <PageHeader title="Dashboard" subtitle={subtitle} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!data && !error && <PanelLoading padding={10} />}
      {data && (
        <Stack spacing={{ xs: 3, md: 3.5 }}>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
              gap: { xs: 1.5, sm: 2 },
              alignItems: "start",
            }}
          >
            {/* Organisation Card -> Primary theme color, opens public org page when clicked */}
            <Paper
              component={data.orgPageStub ? Link : "div"}
              href={data.orgPageStub ? `/${data.orgPageStub}` : undefined}
              sx={{
                p: { xs: 2, sm: 2.5 },
                borderRadius: "12px",
                bgcolor: "primary.main",
                color: "primary.contrastText",
                textDecoration: "none",
                display: "flex",
                alignItems: "center",
                gap: 1.75,
                minHeight: { xs: 84, md: 104 },
                boxShadow: "0 4px 14px rgba(27, 67, 112, 0.16)",
                transition: "background-color 150ms ease, box-shadow 150ms ease, transform 150ms ease",
                ...(data.orgPageStub
                  ? {
                      cursor: "pointer",
                      "&:hover": {
                        bgcolor: "primary.dark",
                        boxShadow: "0 6px 18px rgba(27, 67, 112, 0.24)",
                      },
                    }
                  : {}),
              }}
            >
              <Avatar
                src={data.organisation.logoUrl ?? undefined}
                alt={data.organisation.name}
                variant="rounded"
                sx={{
                  width: { xs: 44, sm: 48 },
                  height: { xs: 44, sm: 48 },
                  borderRadius: "10px",
                  bgcolor: "rgba(255, 255, 255, 0.16)",
                  color: "primary.contrastText",
                  flexShrink: 0,
                }}
              >
                <ApartmentOutlined />
              </Avatar>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="overline"
                  sx={{ display: "block", lineHeight: 1.3, color: "rgba(255, 255, 255, 0.78)" }}
                >
                  ORGANISATION
                </Typography>
                <Typography variant="subtitle1" fontWeight={700} noWrap title={data.organisation.name}>
                  {data.organisation.name}
                </Typography>
                <Typography
                  variant="caption"
                  noWrap
                  sx={{ display: "block", color: "rgba(255, 255, 255, 0.85)" }}
                >
                  {data.orgPageStub ? "View organisation page" : orgTypeLabel(data.organisation.type)}
                </Typography>
              </Box>
              {data.orgPageStub && (
                <OpenInNewOutlined fontSize="small" sx={{ color: "rgba(255, 255, 255, 0.9)", flexShrink: 0 }} />
              )}
            </Paper>

            {/* Branch Card -> Secondary theme color, expands in-place to show branch details */}
            <Paper
              sx={{
                borderRadius: "12px",
                overflow: "hidden",
                bgcolor: "secondary.main",
                color: "secondary.contrastText",
                boxShadow: branchExpanded
                  ? "0 8px 22px rgba(46, 138, 153, 0.28)"
                  : "0 4px 14px rgba(46, 138, 153, 0.18)",
                transition: "box-shadow 150ms ease, background-color 150ms ease",
              }}
            >
              <ButtonBase
                onClick={() => setBranchExpanded((prev) => !prev)}
                aria-expanded={branchExpanded}
                aria-label={`Branch ${data.branch.branchName}`}
                sx={{
                  width: "100%",
                  textAlign: "left",
                  p: { xs: 2, sm: 2.5 },
                  minHeight: { xs: 84, md: 104 },
                  display: "flex",
                  alignItems: "center",
                  gap: 1.75,
                  "&:hover": {
                    bgcolor: "secondary.dark",
                  },
                }}
              >
                <Box
                  sx={{
                    width: { xs: 44, sm: 48 },
                    height: { xs: 44, sm: 48 },
                    borderRadius: "10px",
                    bgcolor: "rgba(255, 255, 255, 0.18)",
                    color: "secondary.contrastText",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <SchoolOutlined />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    variant="overline"
                    sx={{ display: "block", lineHeight: 1.3, color: "rgba(255, 255, 255, 0.8)" }}
                  >
                    BRANCH
                  </Typography>
                  <Typography variant="subtitle1" fontWeight={700} noWrap title={data.branch.branchName}>
                    {data.branch.branchName}
                  </Typography>
                  <Typography
                    variant="caption"
                    noWrap
                    sx={{ display: "block", color: "rgba(255, 255, 255, 0.86)" }}
                  >
                    {branchExpanded ? "Hide branch details" : `${data.branch.branchCode} · Tap for details`}
                  </Typography>
                </Box>
                <ExpandMoreOutlined
                  fontSize="small"
                  sx={{
                    color: "rgba(255, 255, 255, 0.9)",
                    flexShrink: 0,
                    transform: branchExpanded ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 200ms ease",
                  }}
                />
              </ButtonBase>

              <Collapse in={branchExpanded} timeout="auto" unmountOnExit>
                <Box sx={{ px: { xs: 2, sm: 2.5 }, pb: { xs: 2, sm: 2.5 } }}>
                  <Divider sx={{ mb: 2, borderColor: "rgba(255, 255, 255, 0.22)" }} />
                  <Stack spacing={1.5}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                        STATUS
                      </Typography>
                      <Chip
                        label={statusLabel(data.branch.status)}
                        size="small"
                        sx={{
                          bgcolor: "rgba(255, 255, 255, 0.2)",
                          color: "secondary.contrastText",
                          fontWeight: 600,
                        }}
                      />
                    </Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                      <Box>
                        <Typography variant="caption" display="block" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                          CODE
                        </Typography>
                        <Typography variant="body2" fontWeight={600}>
                          {data.branch.branchCode}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" display="block" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                          TYPE
                        </Typography>
                        <Typography variant="body2" fontWeight={600}>
                          {orgTypeLabel(data.branch.type)}
                        </Typography>
                      </Box>
                      <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
                        <Typography variant="caption" display="block" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                          EMAIL
                        </Typography>
                        <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                          {data.branch.emailId}
                        </Typography>
                      </Box>
                      <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
                        <Typography variant="caption" display="block" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                          PHONE
                        </Typography>
                        <Typography variant="body2">
                          {data.branch.phoneNumber || "Not provided"}
                        </Typography>
                      </Box>
                      <Box sx={{ gridColumn: { sm: "1 / -1" } }}>
                        <Typography variant="caption" display="block" sx={{ color: "rgba(255, 255, 255, 0.78)" }}>
                          ADDRESS
                        </Typography>
                        <Typography variant="body2">
                          {formatAddress(data.branch.address)}
                        </Typography>
                      </Box>
                    </Box>
                  </Stack>
                </Box>
              </Collapse>
            </Paper>

            {/* Academic Session Card -> Primary theme color */}
            <Paper
              sx={{
                p: { xs: 2, sm: 2.5 },
                borderRadius: "12px",
                bgcolor: "primary.main",
                color: "primary.contrastText",
                display: "flex",
                alignItems: "center",
                gap: 1.75,
                minHeight: { xs: 84, md: 104 },
                boxShadow: "0 4px 14px rgba(27, 67, 112, 0.16)",
              }}
            >
              <Box
                sx={{
                  width: { xs: 44, sm: 48 },
                  height: { xs: 44, sm: 48 },
                  borderRadius: "10px",
                  bgcolor: "rgba(255, 255, 255, 0.16)",
                  color: "primary.contrastText",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <CalendarMonthOutlined />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  variant="overline"
                  sx={{ display: "block", lineHeight: 1.3, color: "rgba(255, 255, 255, 0.78)" }}
                >
                  ACADEMIC SESSION
                </Typography>
                {data.activeAcademicSession ? (
                  <>
                    <Typography
                      variant="subtitle1"
                      fontWeight={700}
                      noWrap
                      title={data.activeAcademicSession.sessionName || "Current Academic Session"}
                    >
                      {data.activeAcademicSession.sessionName || "Current Academic Session"}
                    </Typography>
                    <Typography
                      variant="caption"
                      noWrap
                      sx={{ display: "block", color: "rgba(255, 255, 255, 0.85)" }}
                    >
                      {formatSessionDate(data.activeAcademicSession.startDate)} –{" "}
                      {formatSessionDate(data.activeAcademicSession.endDate)}
                    </Typography>
                  </>
                ) : (
                  <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.85)" }}>
                    No active session
                  </Typography>
                )}
              </Box>
              {data.activeAcademicSession && (
                <Chip
                  label={statusLabel(data.activeAcademicSession.status)}
                  size="small"
                  sx={{
                    bgcolor: "rgba(255, 255, 255, 0.18)",
                    color: "primary.contrastText",
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                />
              )}
            </Paper>
          </Box>

          {/* My Classes Section -> Secondary theme color boxes */}
          <Box>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
              <Typography variant="h6" fontWeight={700}>
                My Classes
              </Typography>
              <Typography
                component={Link}
                href={myClassesHref}
                variant="body2"
                fontWeight={600}
                color="primary.main"
                sx={{ textDecoration: "none", "&:hover": { textDecoration: "underline" } }}
              >
                Open My Classes
              </Typography>
            </Stack>

            {classesError && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                {classesError}
              </Alert>
            )}

            {!classesData && !classesError ? (
              <PanelLoading padding={5} />
            ) : classesData && classesData.enrollments.length > 0 ? (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "repeat(2, minmax(0, 1fr))",
                    md: "repeat(3, minmax(0, 1fr))",
                  },
                  gap: { xs: 1.5, sm: 2 },
                }}
              >
                {classesData.enrollments.map((enrollment) => {
                  const subjectCount = classesData.subjects.filter(
                    (subject) =>
                      subject.groupType === enrollment.groupType &&
                      subject.groupId === enrollment.groupId,
                  ).length;

                  return (
                    <Paper
                      key={enrollment.orgStudentId}
                      component={Link}
                      href={myClassesHref}
                      sx={{
                        p: { xs: 2, sm: 2.5 },
                        borderRadius: "12px",
                        bgcolor: "secondary.main",
                        color: "secondary.contrastText",
                        textDecoration: "none",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: 1.5,
                        boxShadow: "0 4px 14px rgba(46, 138, 153, 0.18)",
                        transition: "background-color 150ms ease, box-shadow 150ms ease",
                        "&:hover": {
                          bgcolor: "secondary.dark",
                          boxShadow: "0 6px 18px rgba(46, 138, 153, 0.28)",
                        },
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                        <Box
                          sx={{
                            width: 36,
                            height: 36,
                            borderRadius: "8px",
                            bgcolor: "rgba(255, 255, 255, 0.18)",
                            color: "secondary.contrastText",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                          }}
                        >
                          <MenuBookOutlined fontSize="small" />
                        </Box>
                        <Chip
                          label={`#${enrollment.enrollmentNumber}`}
                          size="small"
                          sx={{
                            bgcolor: "rgba(255, 255, 255, 0.18)",
                            color: "secondary.contrastText",
                            fontWeight: 600,
                          }}
                        />
                      </Stack>

                      <Box>
                        <Typography variant="subtitle1" fontWeight={700}>
                          {enrollment.className} ({enrollment.classCode})
                        </Typography>
                        <Typography variant="body2" sx={{ mt: 0.25, color: "rgba(255, 255, 255, 0.86)" }}>
                          {enrollment.groupType === "sections" ? "Section" : "Batch"} {enrollment.groupName}
                        </Typography>
                      </Box>

                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ pt: 0.5 }}>
                        <Typography variant="caption" fontWeight={600} sx={{ color: "rgba(255, 255, 255, 0.92)" }}>
                          {subjectCount} {subjectCount === 1 ? "subject" : "subjects"}
                        </Typography>
                        <ChevronRightOutlined fontSize="small" sx={{ color: "rgba(255, 255, 255, 0.9)" }} />
                      </Stack>
                    </Paper>
                  );
                })}
              </Box>
            ) : (
              <Paper
                component={Link}
                href={myClassesHref}
                sx={{
                  p: { xs: 2, sm: 2.5 },
                  borderRadius: "12px",
                  bgcolor: "secondary.main",
                  color: "secondary.contrastText",
                  textDecoration: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 2,
                  boxShadow: "0 4px 14px rgba(46, 138, 153, 0.18)",
                  transition: "background-color 150ms ease, box-shadow 150ms ease",
                  "&:hover": {
                    bgcolor: "secondary.dark",
                    boxShadow: "0 6px 18px rgba(46, 138, 153, 0.28)",
                  },
                }}
              >
                <Stack direction="row" spacing={1.75} alignItems="center" sx={{ minWidth: 0 }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: "10px",
                      bgcolor: "rgba(255, 255, 255, 0.18)",
                      color: "secondary.contrastText",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <MenuBookOutlined fontSize="small" />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle1" fontWeight={700}>
                      My Classes
                    </Typography>
                    <Typography variant="body2" sx={{ color: "rgba(255, 255, 255, 0.86)" }}>
                      View your enrolled classes, subjects, syllabus, and materials
                    </Typography>
                  </Box>
                </Stack>
                <ChevronRightOutlined fontSize="small" sx={{ color: "rgba(255, 255, 255, 0.9)", flexShrink: 0 }} />
              </Paper>
            )}
          </Box>
        </Stack>
      )}
    </Box>
  );
}
