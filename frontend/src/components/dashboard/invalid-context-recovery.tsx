"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import WarningAmberOutlined from "@mui/icons-material/WarningAmberOutlined";
import { Alert, Box, Button, Container, Paper, Stack, Typography } from "@mui/material";
import { permissionLabel } from "@/lib/formatters";
import { assignmentKey, buildContextQuery } from "@/lib/workspace-context";
import type { Assignment } from "@/types/domain";

export function InvalidContextRecovery({
  reason,
  assignments = [],
  pendingSelection = false,
}: {
  reason: string;
  assignments?: Assignment[];
  pendingSelection?: boolean;
}): ReactElement {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const distinctOrgs = new Set(assignments.map((item) => item.orgId).filter(Boolean));

  const buildTargetHref = (item: Assignment): string => {
    if (!pendingSelection) return `/dashboard${buildContextQuery(item)}`;
    const params = new URLSearchParams(searchParams.toString());
    params.set("role", item.roleId);
    if (item.orgId) params.set("org", item.orgId);
    else params.delete("org");
    if (item.branchId) params.set("branch", item.branchId);
    else params.delete("branch");
    return `${pathname}?${params.toString()}`;
  };

  return (
    <Box component="main" sx={{ py: { xs: 4, md: 6 } }}>
      <Container maxWidth="sm">
        <Paper variant="outlined" sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px" }}>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <WarningAmberOutlined color={pendingSelection ? "primary" : "warning"} fontSize="large" />
              <Typography variant="h6" component="h1" fontWeight={700}>
                {pendingSelection ? "Choose a workspace to continue" : "Workspace assignment unavailable"}
              </Typography>
            </Stack>
            <Alert severity={pendingSelection ? "info" : "warning"}>{reason}</Alert>
            <Typography variant="body2" color="text.secondary">
              {pendingSelection
                ? "Select an authorised workspace below to open this page."
                : "Choose an authorised workspace below or return to Home to continue."}
            </Typography>
            {assignments.length > 0 && (
              <Stack spacing={1}>
                {assignments.slice(0, 8).map((item) => {
                  const orgHint = distinctOrgs.size > 1 && item.orgId ? `Institute ${item.orgId.slice(0, 6)}` : null;
                  const scope = [orgHint, item.branchName ?? "Organisation level"].filter(Boolean).join(" · ");
                  return (
                    <Button
                      key={assignmentKey(item)}
                      component={Link}
                      href={buildTargetHref(item)}
                      variant="outlined"
                      sx={{ justifyContent: "space-between", textTransform: "none" }}
                    >
                      <span>{permissionLabel(item.name)}</span>
                      <span>{scope}</span>
                    </Button>
                  );
                })}
              </Stack>
            )}
            <Box>
              <Button component={Link} href="/dashboard" variant="contained">
                Go to Home
              </Button>
            </Box>
          </Stack>
        </Paper>
      </Container>
    </Box>
  );
}
