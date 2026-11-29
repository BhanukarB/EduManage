"use client";

import { useEffect, useState, type ReactElement } from "react";
import { Alert, Box, Divider, Paper, Stack, Typography } from "@mui/material";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { StatusChip } from "@/components/common/status-chip";
import { api, extractErrorMessage } from "@/lib/api";
import { orgTypeLabel } from "@/lib/formatters";
import type { StudentDashboard as StudentDashboardData } from "@/types/domain";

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

export function StudentDashboard({
  orgId,
  branchId,
  branchName,
}: {
  orgId: string;
  branchId: string;
  branchName: string | null;
}): ReactElement {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api<StudentDashboardData>(`organisations/${orgId}/branches/${branchId}/student-dashboard`)
      .then((result) => {
        if (active) {
          setData(result);
          setError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(extractErrorMessage(reason, "Could not load student dashboard details."));
        }
      });
    return () => {
      active = false;
    };
  }, [orgId, branchId]);

  const subtitle = data
    ? `${data.organisation.name} — ${data.branch.branchName}`
    : branchName ?? "Your student workspace";

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 1200, mx: "auto", p: { xs: 2, md: 5 } }}>
      <PageHeader title="Dashboard" subtitle={subtitle} />
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!data && !error && <PanelLoading padding={10} />}
      {data && (
        <Stack spacing={2.5}>
          <Paper
            variant="outlined"
            sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px", borderLeft: "4px solid", borderLeftColor: "primary.main" }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <CalendarMonthOutlined color="primary" fontSize="small" />
              <Typography variant="overline" color="primary.main" fontWeight={700}>
                ACTIVE ACADEMIC SESSION
              </Typography>
            </Stack>
            {data.activeAcademicSession ? (
              <>
                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  justifyContent="space-between"
                  alignItems={{ xs: "flex-start", sm: "center" }}
                  spacing={1.5}
                  sx={{ mt: 1 }}
                >
                  <Box>
                    <Typography variant="h5" fontWeight={700}>
                      {data.activeAcademicSession.sessionName || "Current Academic Session"}
                    </Typography>
                    <Typography color="text.secondary" sx={{ mt: 0.5 }}>
                      {formatSessionDate(data.activeAcademicSession.startDate)} –{" "}
                      {formatSessionDate(data.activeAcademicSession.endDate)}
                    </Typography>
                  </Box>
                  <StatusChip status={data.activeAcademicSession.status} />
                </Stack>
              </>
            ) : (
              <Typography color="text.secondary" sx={{ mt: 1 }}>
                No academic session is currently active for this organisation.
              </Typography>
            )}
          </Paper>

          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2.5 }}>
            <Paper variant="outlined" sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px" }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <ApartmentOutlined color="primary" fontSize="small" />
                <Typography variant="overline" color="primary.main" fontWeight={700}>
                  ORGANISATION DETAILS
                </Typography>
              </Stack>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2} sx={{ mt: 1 }}>
                <Box>
                  <Typography variant="h6" fontWeight={700}>
                    {data.organisation.name}
                  </Typography>
                  {data.organisation.tagline && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      {data.organisation.tagline}
                    </Typography>
                  )}
                </Box>
                <StatusChip status={data.organisation.status} />
              </Stack>
              <Divider sx={{ my: 2.5 }} />
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2.5 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    TYPE
                  </Typography>
                  <Typography>{orgTypeLabel(data.organisation.type)}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    EMAIL
                  </Typography>
                  <Typography sx={{ overflowWrap: "anywhere" }}>{data.organisation.emailId}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    PHONE
                  </Typography>
                  <Typography>{data.organisation.phoneNumber || "Not provided"}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    ADDRESS
                  </Typography>
                  <Typography>{formatAddress(data.organisation.address)}</Typography>
                </Box>
              </Box>
            </Paper>

            <Paper variant="outlined" sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px" }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <SchoolOutlined color="primary" fontSize="small" />
                <Typography variant="overline" color="primary.main" fontWeight={700}>
                  YOUR BRANCH
                </Typography>
              </Stack>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2} sx={{ mt: 1 }}>
                <Box>
                  <Typography variant="h6" fontWeight={700}>
                    {data.branch.branchName}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    Branch code: {data.branch.branchCode}
                  </Typography>
                </Box>
                <StatusChip status={data.branch.status} />
              </Stack>
              <Divider sx={{ my: 2.5 }} />
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2.5 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    TYPE
                  </Typography>
                  <Typography>{orgTypeLabel(data.branch.type)}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    EMAIL
                  </Typography>
                  <Typography sx={{ overflowWrap: "anywhere" }}>{data.branch.emailId}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    PHONE
                  </Typography>
                  <Typography>{data.branch.phoneNumber || "Not provided"}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    ADDRESS
                  </Typography>
                  <Typography>{formatAddress(data.branch.address)}</Typography>
                </Box>
              </Box>
            </Paper>
          </Box>
        </Stack>
      )}
    </Box>
  );
}
