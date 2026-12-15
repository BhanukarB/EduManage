"use client";

import type { ReactElement } from "react";
import Link from "next/link";
import WarningAmberOutlined from "@mui/icons-material/WarningAmberOutlined";
import { Alert, Box, Button, Container, Paper, Stack, Typography } from "@mui/material";
import { permissionLabel } from "@/lib/formatters";
import { assignmentKey, buildContextQuery } from "@/lib/workspace-context";
import type { Assignment } from "@/types/domain";

export function InvalidContextRecovery({
  reason,
  assignments = [],
}: {
  reason: string;
  assignments?: Assignment[];
}): ReactElement {
  return (
    <Box component="main" sx={{ py: { xs: 4, md: 6 } }}>
      <Container maxWidth="sm">
        <Paper variant="outlined" sx={{ p: { xs: 3, md: 4 }, borderRadius: "12px" }}>
          <Stack spacing={2.5}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <WarningAmberOutlined color="warning" fontSize="large" />
              <Typography variant="h6" component="h1" fontWeight={700}>
                Workspace assignment unavailable
              </Typography>
            </Stack>
            <Alert severity="warning">{reason}</Alert>
            <Typography variant="body2" color="text.secondary">
              Choose an authorised workspace below or return to Home to continue.
            </Typography>
            {assignments.length > 0 && (
              <Stack spacing={1}>
                {assignments.slice(0, 6).map((item) => (
                  <Button
                    key={assignmentKey(item)}
                    component={Link}
                    href={`/dashboard${buildContextQuery(item)}`}
                    variant="outlined"
                    sx={{ justifyContent: "space-between", textTransform: "none" }}
                  >
                    <span>{permissionLabel(item.name)}</span>
                    <span>{item.branchName ?? "Organisation level"}</span>
                  </Button>
                ))}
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
