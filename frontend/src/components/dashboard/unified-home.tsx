"use client";

import { useMemo, type ReactElement } from "react";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import ArrowForwardOutlined from "@mui/icons-material/ArrowForwardOutlined";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import ChecklistOutlined from "@mui/icons-material/ChecklistOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import HistoryOutlined from "@mui/icons-material/HistoryOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import SwapHorizOutlined from "@mui/icons-material/SwapHorizOutlined";
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  Container,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { useWorkspaceContext } from "@/lib/active-context";
import { permissionLabel } from "@/lib/formatters";
import {
  RESPONSIBILITY_META,
  WORKSPACE_TASKS,
  getRecentWorkspaceItems,
  responsibilityGroupForRole,
  type ResponsibilityGroup,
} from "@/lib/workspace-context";

interface ShortcutSpec {
  taskId: string;
  icon: ReactElement;
  color: "primary" | "secondary" | "success" | "warning";
}

const GROUP_SHORTCUTS: Record<ResponsibilityGroup, {
  overviewTaskId: string;
  items: ShortcutSpec[];
}> = {
  teaching: {
    overviewTaskId: "teaching:overview",
    items: [
      { taskId: "teaching:attendance", icon: <ChecklistOutlined />, color: "success" },
      { taskId: "teaching:classes", icon: <SchoolOutlined />, color: "primary" },
      { taskId: "teaching:ai-questions", icon: <AutoAwesomeOutlined />, color: "primary" },
      { taskId: "teaching:tests", icon: <AssignmentTurnedInOutlined />, color: "warning" },
    ],
  },
  branch: {
    overviewTaskId: "branch:overview",
    items: [
      { taskId: "branch:students", icon: <BadgeOutlined />, color: "primary" },
      { taskId: "branch:classes", icon: <SchoolOutlined />, color: "secondary" },
      { taskId: "branch:staff", icon: <GroupsOutlined />, color: "success" },
    ],
  },
  institute: {
    overviewTaskId: "institute:overview",
    items: [
      { taskId: "institute:branches", icon: <ApartmentOutlined />, color: "primary" },
      { taskId: "institute:staff", icon: <GroupsOutlined />, color: "secondary" },
      { taskId: "institute:academic-years", icon: <CalendarMonthOutlined />, color: "warning" },
      { taskId: "institute:website", icon: <PublicOutlined />, color: "success" },
    ],
  },
};

export function UnifiedHome(): ReactElement {
  const ctx = useWorkspaceContext();
  const assignments = useMemo(() => ctx?.assignments ?? [], [ctx?.assignments]);
  const selected = ctx?.selectedAssignment ?? assignments[0] ?? null;

  const availableGroups = useMemo(() => {
    const order: ResponsibilityGroup[] = ["teaching", "branch", "institute"];
    const present = new Set<ResponsibilityGroup>();
    for (const item of assignments) {
      const group = responsibilityGroupForRole(item.name);
      if (group) present.add(group);
    }
    return order.filter((group) => present.has(group));
  }, [assignments]);

  const recentItems = useMemo(
    () => getRecentWorkspaceItems(ctx?.userKey, selected?.orgId).slice(0, 4),
    [ctx?.userKey, selected?.orgId],
  );

  const hasMultipleScopes = useMemo(() => {
    const orgs = new Set(assignments.map((item) => item.orgId).filter(Boolean));
    const branches = new Set(assignments.map((item) => item.branchId).filter(Boolean));
    return orgs.size > 1 || branches.size > 1;
  }, [assignments]);

  const activeOrgLabel = selected?.orgId
    ? (ctx?.orgNames[selected.orgId] ?? "Organisation")
    : "EdBook Workspace";
  const activeRoleLabel = selected ? permissionLabel(selected.name) : "";

  return (
    <Box component="main" sx={{ py: { xs: 2.5, md: 4 } }}>
      <Container maxWidth="lg">
        <Stack spacing={3}>
          <Paper
            variant="outlined"
            sx={{
              p: { xs: 2.5, md: 3 },
              borderRadius: "12px",
              display: "flex",
              flexDirection: { xs: "column", sm: "row" },
              alignItems: { xs: "flex-start", sm: "center" },
              justifyContent: "space-between",
              gap: 2,
            }}
          >
            <Box>
              <Typography variant="h5" component="h1" fontWeight={700}>
                Welcome back
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                <Chip size="small" color="primary" variant="outlined" label={activeOrgLabel} />
                {selected?.branchName && (
                  <Chip size="small" variant="outlined" label={selected.branchName} />
                )}
                {activeRoleLabel && (
                  <Chip size="small" color="secondary" variant="outlined" label={`Current: ${activeRoleLabel}`} />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                Choose an action below — EdBook automatically uses the right responsibility for you.
              </Typography>
            </Box>
            {hasMultipleScopes && ctx && (
              <Button
                variant="outlined"
                size="small"
                startIcon={<SwapHorizOutlined />}
                onClick={ctx.openContextSwitcher}
                sx={{ flexShrink: 0 }}
              >
                Switch context
              </Button>
            )}
          </Paper>

          {recentItems.length > 0 && ctx && (
            <Box>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}>
                <HistoryOutlined fontSize="small" color="action" />
                <Typography variant="subtitle1" fontWeight={700}>
                  Continue working
                </Typography>
              </Stack>
              <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
                {recentItems.map((item) => (
                  <Chip
                    key={`${item.taskId}:${item.branchId ?? "org"}`}
                    clickable
                    variant="outlined"
                    icon={<DescriptionOutlined />}
                    label={item.branchName ? `${item.label} · ${item.branchName}` : item.label}
                    onClick={() => ctx.navigateToHref(item.href)}
                    sx={{ borderRadius: "10px", py: 0.5 }}
                  />
                ))}
              </Stack>
            </Box>
          )}

          {availableGroups.map((group) => {
            const meta = RESPONSIBILITY_META[group];
            const config = GROUP_SHORTCUTS[group];
            return (
              <Box key={group}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                  <Typography variant="h6" fontWeight={700}>
                    {meta.label}
                  </Typography>
                  {ctx && (
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlined />}
                      onClick={() => ctx.navigateToTask(config.overviewTaskId)}
                    >
                      Open overview
                    </Button>
                  )}
                </Stack>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: {
                      xs: "1fr",
                      sm: "repeat(2, minmax(0, 1fr))",
                      md: `repeat(${Math.min(config.items.length, 4)}, minmax(0, 1fr))`,
                    },
                    gap: 1.5,
                  }}
                >
                  {config.items.map((shortcut) => {
                    const task = WORKSPACE_TASKS[shortcut.taskId];
                    if (!task || !ctx) return null;
                    return (
                      <Paper key={task.id} variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
                        <ButtonBase
                          onClick={() => ctx.navigateToTask(task.id)}
                          sx={{
                            width: "100%",
                            p: 2,
                            textAlign: "left",
                            justifyContent: "flex-start",
                            "&:hover": { bgcolor: "action.hover" },
                          }}
                        >
                          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ width: "100%" }}>
                            <Box
                              sx={{
                                width: 40,
                                height: 40,
                                borderRadius: "10px",
                                bgcolor: `${shortcut.color}.main`,
                                color: `${shortcut.color}.contrastText`,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              {shortcut.icon}
                            </Box>
                            <Box sx={{ minWidth: 0, flex: 1 }}>
                              <Typography variant="subtitle2" fontWeight={700} noWrap>
                                {task.label}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" noWrap display="block">
                                {task.subtitle}
                              </Typography>
                            </Box>
                            <ArrowForwardOutlined fontSize="small" color="action" />
                          </Stack>
                        </ButtonBase>
                      </Paper>
                    );
                  })}
                </Box>
              </Box>
            );
          })}
        </Stack>
      </Container>
    </Box>
  );
}
