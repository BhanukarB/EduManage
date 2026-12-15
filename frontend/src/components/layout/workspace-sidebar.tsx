"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import MenuOutlined from "@mui/icons-material/MenuOutlined";
import MenuOpenOutlined from "@mui/icons-material/MenuOpenOutlined";
import DashboardOutlined from "@mui/icons-material/DashboardOutlined";
import HomeOutlined from "@mui/icons-material/HomeOutlined";
import NotificationsOutlined from "@mui/icons-material/NotificationsOutlined";
import PersonOutline from "@mui/icons-material/PersonOutline";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import AccessTimeOutlined from "@mui/icons-material/AccessTimeOutlined";
import AssignmentTurnedInOutlined from "@mui/icons-material/AssignmentTurnedInOutlined";
import AutoAwesomeOutlined from "@mui/icons-material/AutoAwesomeOutlined";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import ChecklistOutlined from "@mui/icons-material/ChecklistOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import ExpandLessOutlined from "@mui/icons-material/ExpandLessOutlined";
import ExpandMoreOutlined from "@mui/icons-material/ExpandMoreOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import MoreHorizOutlined from "@mui/icons-material/MoreHorizOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import SwapHorizOutlined from "@mui/icons-material/SwapHorizOutlined";
import {
  Avatar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import { ProfileLink } from "@/components/profile-link";
import { NotificationBell } from "@/components/layout/notification-bell";
import { BrandLogo } from "@/components/layout/brand-logo";
import { readApi } from "@/lib/api";
import { permissionLabel } from "@/lib/formatters";
import {
  WorkspaceContextProvider,
  getActiveDirtyLabel,
  type NotificationTargetInput,
  type PickerRequest,
} from "@/lib/active-context";
import { notificationLink, resolveNotificationNavigation } from "@/lib/notification-link";
import {
  RESPONSIBILITY_META,
  WORKSPACE_TASKS,
  assignmentKey,
  buildContextQuery,
  buildTaskHref,
  getScopedRememberedBranch,
  isMultiRoleAssignments,
  recordRecentWorkspaceItem,
  resolveTaskAssignment,
  responsibilityGroupForRole,
  setScopedRememberedBranch,
  validateExplicitContext,
  type ResponsibilityGroup,
} from "@/lib/workspace-context";
import type { Assignment, Organisation } from "@/types/domain";

const dashboard = { label: "Dashboard", href: "/dashboard", icon: <DashboardOutlined /> };
const navigation = {
  member: [dashboard],
  organisation: [
    { label: "Home", href: "/dashboard", icon: <HomeOutlined /> },
    { label: "Branches", href: "/branches", icon: <ApartmentOutlined /> },
    { label: "Teachers & Staff", href: "/members", icon: <GroupsOutlined /> },
    { label: "Academic Years", href: "/academic-sessions", icon: <CalendarMonthOutlined /> },
    { label: "Subjects", href: "/subjects", icon: <MenuBookOutlined /> },
    { label: "My Website", href: "/org-page", icon: <PublicOutlined /> },
  ],
  branch: [
    { label: "Home", href: "/dashboard", icon: <HomeOutlined /> },
    { label: "Students", href: "/students", icon: <BadgeOutlined /> },
    { label: "Teachers & Staff", href: "/staff", icon: <GroupsOutlined /> },
    { label: "Classes", href: "/classes", icon: <SchoolOutlined /> },
    { label: "Subjects & Syllabus", href: "/subjects", icon: <MenuBookOutlined /> },
    { label: "Class Timings", href: "/timings", icon: <AccessTimeOutlined /> },
  ],
  super: [
    { label: "Organisations", href: "/organisations", icon: <ApartmentOutlined /> },
    { label: "Role Manager", href: "/role-manager", icon: <AdminPanelSettingsOutlined /> },
  ],
  student: [
    { label: "Home", href: "/dashboard", icon: <HomeOutlined /> },
    { label: "My Classes", href: "/my-classes", icon: <SchoolOutlined /> },
  ],
  teacher: [
    { label: "Home", href: "/dashboard", icon: <HomeOutlined /> },
    { label: "My Classes", href: "/classes", icon: <SchoolOutlined /> },
  ],
};

const UNIFIED_GROUPS: {
  group: ResponsibilityGroup;
  icon: ReactElement;
  items: [string, ReactElement][];
}[] = [
  {
    group: "teaching",
    icon: <SchoolOutlined />,
    items: [
      ["teaching:overview", <DashboardOutlined key="o" />],
      ["teaching:classes", <SchoolOutlined key="c" />],
      ["teaching:attendance", <ChecklistOutlined key="a" />],
      ["teaching:study-notes", <DescriptionOutlined key="s" />],
      ["teaching:ai-questions", <AutoAwesomeOutlined key="q" />],
      ["teaching:tests", <AssignmentTurnedInOutlined key="t" />],
    ],
  },
  {
    group: "branch",
    icon: <ApartmentOutlined />,
    items: [
      ["branch:overview", <DashboardOutlined key="o" />],
      ["branch:students", <BadgeOutlined key="s" />],
      ["branch:classes", <SchoolOutlined key="c" />],
      ["branch:staff", <GroupsOutlined key="f" />],
      ["branch:timings", <AccessTimeOutlined key="t" />],
      ["branch:subjects", <MenuBookOutlined key="b" />],
    ],
  },
  {
    group: "institute",
    icon: <AdminPanelSettingsOutlined />,
    items: [
      ["institute:overview", <DashboardOutlined key="o" />],
      ["institute:branches", <ApartmentOutlined key="b" />],
      ["institute:staff", <GroupsOutlined key="s" />],
      ["institute:academic-years", <CalendarMonthOutlined key="a" />],
      ["institute:subjects", <MenuBookOutlined key="j" />],
      ["institute:website", <PublicOutlined key="w" />],
    ],
  },
];

export function WorkspaceShell({ role, email, userKey, initiallyHidden, assignments, children }: {
  role: keyof typeof navigation;
  email?: string;
  userKey?: string;
  initiallyHidden: boolean;
  assignments: Assignment[];
  children: ReactNode;
}): ReactElement {
  const mobile = useMediaQuery(useTheme().breakpoints.down("sm"));
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [hidden, setHidden] = useState(initiallyHidden);
  const [pickerRequest, setPickerRequest] = useState<PickerRequest | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{ label: string; run: () => void } | null>(null);
  const [orgNames, setOrgNames] = useState<Record<string, string>>({});
  const [manualGroupToggle, setManualGroupToggle] = useState<Partial<Record<ResponsibilityGroup, boolean>>>({});

  const isMultiRole = useMemo(() => isMultiRoleAssignments(assignments), [assignments]);

  const requestedRole = searchParams.get("role") ?? undefined;
  const requestedOrg = searchParams.get("org") ?? undefined;
  const requestedBranch = searchParams.get("branch") ?? undefined;
  const workspaceParam = searchParams.get("workspace");
  const taskParam = searchParams.get("task");
  const tabParam = searchParams.get("tab");

  const contextValidation = useMemo(
    () => validateExplicitContext(assignments, { roleId: requestedRole, orgId: requestedOrg, branchId: requestedBranch }),
    [assignments, requestedRole, requestedOrg, requestedBranch],
  );

  const selected: Assignment | null = useMemo(() => {
    if (contextValidation.status === "valid") return contextValidation.assignment;
    if (contextValidation.status === "invalid") return null;
    if (contextValidation.status === "ambiguous") return contextValidation.matches[0] ?? null;
    return assignments.find((item) => item.name === "super_admin")
      ?? assignments.find((item) => item.name === "org_admin")
      ?? assignments.find((item) => item.name === "branch_manager")
      ?? assignments.find((item) => item.name === "teacher")
      ?? assignments[0]
      ?? null;
  }, [assignments, contextValidation]);

  // Fetch organisation display name when acting as org_admin (avoids 403 for teacher/branch_manager).
  useEffect(() => {
    if (!selected?.orgId || selected.name !== "org_admin" || orgNames[selected.orgId]) return;
    let active = true;
    void readApi<Organisation>("organisations/current", 60_000, {
      roleId: selected.roleId,
      orgId: selected.orgId,
      branchId: selected.branchId,
    })
      .then((org) => {
        if (active && org?.id && org?.name) {
          setOrgNames((prev) => ({ ...prev, [org.id]: org.name }));
        }
      })
      .catch(() => {
        // Non-critical display enhancement.
      });
    return () => {
      active = false;
    };
  }, [selected, orgNames]);

  // Unique (roleId, orgId) pairs for single-role selector without collapsing multiple orgs.
  const roleOrgAssignments = useMemo(() => {
    const unique = new Map<string, Assignment>();
    for (const assignment of assignments) {
      const key = `${assignment.roleId}:${assignment.orgId ?? ""}`;
      if (!unique.has(key)) unique.set(key, assignment);
    }
    return [...unique.values()];
  }, [assignments]);

  const selectedRole = selected?.name === "super_admin" ? "super" : selected?.name === "org_admin" ? "organisation"
    : selected?.name === "branch_manager" ? "branch"
    : selected?.name === "teacher" ? "teacher"
    : selected?.name === "student" ? "student" : role;
  const isBranchManager = selected?.name === "branch_manager";
  const isOrgAdmin = selected?.name === "org_admin";
  const isSimplifiedUser = selected?.name === "teacher" || selected?.name === "student" || isBranchManager || isOrgAdmin;

  const branchOptions = useMemo(
    () => (selected
      ? assignments.filter((item) => item.roleId === selected.roleId && item.orgId === selected.orgId && item.branchId)
      : []),
    [assignments, selected],
  );

  // Normalize missing URL context once on initial load (only when no explicit context was requested).
  useEffect(() => {
    if (!requestedRole && !requestedOrg && !requestedBranch && selected) {
      const query = buildContextQuery(selected);
      const currentSearch = searchParams.toString();
      const target = currentSearch ? `${pathname}?${currentSearch}` : `${pathname}${query}`;
      if (!currentSearch) {
        router.replace(target);
      }
    }
  }, [requestedRole, requestedOrg, requestedBranch, selected, pathname, router, searchParams]);

  // Remember valid selected context scoped to user and org.
  useEffect(() => {
    if (selected?.orgId && selected.branchId) {
      setScopedRememberedBranch(userKey, selected.orgId, selected.roleId, selected.branchId);
    }
  }, [selected, userKey]);

  const runWithUnsavedGuard = useCallback((run: () => void): void => {
    const dirtyLabel = getActiveDirtyLabel();
    if (dirtyLabel) {
      setPendingLeaveAction({ label: dirtyLabel, run });
      return;
    }
    run();
  }, []);

  const navigateToHref = useCallback((href: string, assignment?: Assignment): void => {
    runWithUnsavedGuard(() => {
      if (assignment?.orgId && assignment.branchId) {
        setScopedRememberedBranch(userKey, assignment.orgId, assignment.roleId, assignment.branchId);
      }
      setMenuOpen(false);
      router.push(href);
    });
  }, [router, runWithUnsavedGuard, userKey]);

  const navigateToTask = useCallback((taskId: string): void => {
    const task = WORKSPACE_TASKS[taskId];
    if (!task) return;

    const firstRoleMatch = assignments.find((item) => item.name === task.requiredRole);
    const targetOrgForMemory = selected?.orgId ?? firstRoleMatch?.orgId ?? null;
    const rememberedBranch = firstRoleMatch && targetOrgForMemory
      ? getScopedRememberedBranch(userKey, targetOrgForMemory, firstRoleMatch.roleId)
      : null;

    const resolution = resolveTaskAssignment({
      assignments,
      requiredRole: task.requiredRole,
      current: selected ? { roleId: selected.roleId, orgId: selected.orgId, branchId: selected.branchId } : undefined,
      remembered: { branchId: rememberedBranch },
    });

    const commit = (assignment: Assignment): void => {
      const href = buildTaskHref(task, assignment);
      recordRecentWorkspaceItem(userKey, {
        taskId: task.id,
        label: task.label,
        group: task.group,
        href,
        orgId: assignment.orgId,
        branchId: assignment.branchId,
        branchName: assignment.branchName,
        visitedAt: Date.now(),
      });
      navigateToHref(href, assignment);
    };

    if (resolution.status === "resolved") {
      commit(resolution.assignment);
      return;
    }

    if (resolution.status === "ambiguous") {
      const subtitle = resolution.reason === "branch-unavailable"
        ? `${task.label} is not available at your current branch. Choose an authorised branch to continue.`
        : resolution.reason === "cross-org"
          ? `${task.label} is in a different organisation. Choose the workspace you want to open.`
          : `Choose which branch to open for ${task.label}.`;
      setPickerRequest({
        title: task.label,
        subtitle,
        candidates: resolution.candidates,
        onSelect: commit,
      });
    }
  }, [assignments, navigateToHref, selected, userKey]);

  const selectContext = useCallback((roleId: string, branchId?: string, preservePath = false, orgId?: string | null): void => {
    const targetOrg = orgId ?? selected?.orgId ?? undefined;
    const eligible = assignments.filter((item) => item.roleId === roleId && (!targetOrg || item.orgId === targetOrg) && item.branchId);
    const validBranchId = branchId && eligible.some((item) => item.branchId === branchId) ? branchId : undefined;
    const match = assignments.find((item) =>
      item.roleId === roleId
      && (!targetOrg || item.orgId === targetOrg)
      && (!validBranchId || item.branchId === validBranchId),
    ) ?? assignments.find((item) => item.roleId === roleId);
    if (!match) return;

    const params = new URLSearchParams(preservePath ? searchParams.toString() : "");
    params.set("role", match.roleId);
    if (match.orgId) params.set("org", match.orgId);
    else params.delete("org");
    const chosenBranch = validBranchId ? match.branchId : eligible.length === 1 ? eligible[0].branchId : null;
    if (chosenBranch) params.set("branch", chosenBranch);
    else params.delete("branch");

    if (match.orgId) {
      setScopedRememberedBranch(userKey, match.orgId, match.roleId, chosenBranch ?? null);
    }
    const targetPath = preservePath ? pathname : "/dashboard";
    runWithUnsavedGuard(() => {
      setMenuOpen(false);
      setSwitcherOpen(false);
      if (preservePath) router.replace(`${targetPath}?${params.toString()}`);
      else router.push(`${targetPath}?${params.toString()}`);
    });
  }, [assignments, pathname, router, runWithUnsavedGuard, searchParams, selected?.orgId, userKey]);

  function toggleSidebar(): void {
    document.cookie = `cm_sidebar_hidden=${hidden ? "0" : "1"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setHidden(!hidden);
  }

  const toggleLabel = hidden ? "Show sidebar" : "Hide sidebar";
  const compact = !isMultiRole && selectedRole === "organisation";
  let section = "/" + pathname.split("/")[1];
  if (selectedRole === "branch" && section === "/branches") section = "/dashboard";
  if (selectedRole === "super" && section === "/dashboard") section = "/organisations";

  const isHomeRoute = pathname === "/dashboard" && workspaceParam !== "teaching" && workspaceParam !== "branch" && workspaceParam !== "institute";
  const activeGroup: ResponsibilityGroup | null = useMemo(() => {
    if (!isMultiRole || isHomeRoute) return null;
    if (workspaceParam === "teaching") return "teaching";
    if (workspaceParam === "branch") return "branch";
    if (workspaceParam === "institute") return "institute";
    return responsibilityGroupForRole(selected?.name);
  }, [isMultiRole, isHomeRoute, selected?.name, workspaceParam]);

  const activeUnifiedTaskId = useMemo(() => {
    if (!isMultiRole) return null;
    if (isHomeRoute) return "home";
    if (pathname === "/dashboard") {
      if (workspaceParam === "teaching") return "teaching:overview";
      if (workspaceParam === "branch") return "branch:overview";
      if (workspaceParam === "institute") return "institute:overview";
    }
    if (selected?.name === "teacher") {
      if (pathname.startsWith("/classes/") && pathname.endsWith("/students")) {
        if (tabParam === "attendance") return "teaching:attendance";
        if (tabParam === "study-material") return "teaching:study-notes";
        if (tabParam === "question-material") return "teaching:ai-questions";
        if (tabParam === "assessments") return "teaching:tests";
      }
      if (pathname === "/classes") {
        if (taskParam === "attendance") return "teaching:attendance";
        if (taskParam === "study-material") return "teaching:study-notes";
        if (taskParam === "question-material") return "teaching:ai-questions";
        if (taskParam === "assessments") return "teaching:tests";
        return "teaching:classes";
      }
    }
    if (selected?.name === "branch_manager") {
      if (pathname === "/students") return "branch:students";
      if (pathname.startsWith("/classes")) return "branch:classes";
      if (pathname === "/staff") return "branch:staff";
      if (pathname === "/timings") return "branch:timings";
      if (pathname === "/subjects") return "branch:subjects";
      if (pathname.startsWith("/branches/")) return "branch:overview";
    }
    if (selected?.name === "org_admin") {
      if (pathname.startsWith("/branches")) return "institute:branches";
      if (pathname === "/members") return "institute:staff";
      if (pathname === "/academic-sessions") return "institute:academic-years";
      if (pathname === "/subjects") return "institute:subjects";
      if (pathname === "/org-page") return "institute:website";
    }
    return null;
  }, [isHomeRoute, isMultiRole, pathname, selected?.name, tabParam, taskParam, workspaceParam]);

  const availableUnifiedGroups = useMemo(() => {
    if (!isMultiRole) return [];
    return UNIFIED_GROUPS.filter(({ group }) =>
      assignments.some((item) => responsibilityGroupForRole(item.name) === group),
    );
  }, [assignments, isMultiRole]);

  const expanded = mobile || !hidden;
  const currentContextLabel = useMemo(() => {
    if (!selected) return "No active workspace";
    const orgLabel = selected.orgId ? orgNames[selected.orgId] : null;
    const respLabel = activeGroup
      ? RESPONSIBILITY_META[activeGroup].shortLabel
      : permissionLabel(selected.name);
    return [orgLabel, selected.branchName, respLabel].filter(Boolean).join(" · ");
  }, [activeGroup, orgNames, selected]);

  const sidebar = (
    <Box component="nav" aria-label="Workspace" sx={{
      position: "sticky", top: 0, height: "100dvh", overflowY: "auto",
      width: expanded ? (compact ? 240 : 260) : 48, maxWidth: "85vw", flexShrink: 0,
      bgcolor: "background.paper", borderRight: "1px solid", borderColor: "divider",
      p: expanded ? (compact ? 2 : 2.5) : 0.5, display: mobile ? "flex" : { xs: "none", sm: "flex" }, flexDirection: "column",
      pt: 3,
    }}>
      <Tooltip title={mobile ? "Close navigation" : toggleLabel} placement="right">
        <IconButton aria-label={mobile ? "Close navigation" : toggleLabel} aria-expanded={expanded} aria-controls="workspace-navigation"
          onClick={mobile ? () => setMenuOpen(false) : toggleSidebar} sx={{ alignSelf: "center", mb: 1 }}>
          {expanded ? <MenuOpenOutlined /> : <MenuOutlined />}
        </IconButton>
      </Tooltip>
      <Box id="workspace-navigation" sx={{ display: expanded ? "flex" : "none", flexDirection: "column", flex: 1 }}>
        <Box sx={{ px: 1, mb: 2.5, pb: 2, borderBottom: "1px solid", borderColor: "divider", display: "flex", alignItems: "center", gap: 1.25 }}>
          <BrandLogo size="sm" />
          <Typography
            variant="h6"
            component="span"
            sx={{ fontSize: "2rem", fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1, userSelect: "none" }}
          >
            <Box component="span" sx={{ color: "primary.main" }}>ed</Box>
            <Box component="span" sx={{ color: "secondary.main" }}>book</Box>
          </Typography>
        </Box>

        {isMultiRole ? (
          <List disablePadding>
            <ListItemButton
              aria-label="Home"
              aria-current={isHomeRoute ? "page" : undefined}
              selected={isHomeRoute}
              onClick={() => {
                const query = selected ? buildContextQuery(selected) : "";
                navigateToHref(`/dashboard${query}`);
              }}
              sx={{
                borderRadius: "10px",
                mb: 1,
                "&.Mui-selected": {
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  "&:hover": { bgcolor: "primary.dark" },
                  "& .MuiListItemIcon-root": { color: "inherit" },
                },
              }}
            >
              <ListItemIcon sx={{ minWidth: 38, color: "inherit", justifyContent: "center" }}>
                <HomeOutlined />
              </ListItemIcon>
              <ListItemText primary="Home" primaryTypographyProps={{ fontWeight: 600 }} />
            </ListItemButton>

            {availableUnifiedGroups.map(({ group, icon, items }) => {
              const meta = RESPONSIBILITY_META[group];
              const isOpen = manualGroupToggle[group] ?? (activeGroup === group);
              return (
                <Box key={group} sx={{ mb: 0.75 }}>
                  <ListItemButton
                    onClick={() => setManualGroupToggle((prev) => ({ ...prev, [group]: !isOpen }))}
                    aria-expanded={isOpen}
                    sx={{ borderRadius: "10px", py: 0.9 }}
                  >
                    <ListItemIcon sx={{ minWidth: 38, color: activeGroup === group ? "primary.main" : "text.secondary", justifyContent: "center" }}>
                      {icon}
                    </ListItemIcon>
                    <ListItemText
                      primary={meta.label}
                      primaryTypographyProps={{
                        variant: "body2",
                        fontWeight: 700,
                        color: activeGroup === group ? "primary.main" : "text.primary",
                      }}
                    />
                    {isOpen ? <ExpandLessOutlined fontSize="small" /> : <ExpandMoreOutlined fontSize="small" />}
                  </ListItemButton>
                  <Collapse in={isOpen} timeout="auto" unmountOnExit>
                    <List disablePadding sx={{ pl: 1.5, pt: 0.25 }}>
                      {items.map(([taskId, itemIcon]) => {
                        const label = WORKSPACE_TASKS[taskId]?.label ?? taskId;
                        const isSelected = activeUnifiedTaskId === taskId;
                        return (
                          <ListItemButton
                            key={taskId}
                            aria-label={label}
                            aria-current={isSelected ? "page" : undefined}
                            selected={isSelected}
                            onClick={() => navigateToTask(taskId)}
                            sx={{
                              borderRadius: "10px",
                              mb: 0.35,
                              py: 0.75,
                              "&.Mui-selected": {
                                bgcolor: "primary.main",
                                color: "primary.contrastText",
                                "&:hover": { bgcolor: "primary.dark" },
                                "& .MuiListItemIcon-root": { color: "inherit" },
                              },
                            }}
                          >
                            <ListItemIcon sx={{ minWidth: 34, color: "inherit", justifyContent: "center" }}>
                              {itemIcon}
                            </ListItemIcon>
                            <ListItemText primary={label} primaryTypographyProps={{ variant: "body2" }} />
                          </ListItemButton>
                        );
                      })}
                    </List>
                  </Collapse>
                </Box>
              );
            })}
          </List>
        ) : (
          <List disablePadding>
            {roleOrgAssignments.length > 0 && !(isSimplifiedUser && roleOrgAssignments.length === 1 && branchOptions.length <= 1) && (
              <Stack spacing={1.5} sx={{ mb: 2 }}>
                {(!isSimplifiedUser || roleOrgAssignments.length > 1) && (
                  <TextField
                    select
                    size="small"
                    label={isSimplifiedUser ? "Using EdBook as" : "Acting role"}
                    value={selected ? `${selected.roleId}:${selected.orgId ?? ""}` : ""}
                    onChange={(event) => {
                      const [nextRoleId, nextOrgId] = event.target.value.split(":");
                      const remembered = nextOrgId ? getScopedRememberedBranch(userKey, nextOrgId, nextRoleId) : null;
                      selectContext(nextRoleId, remembered ?? undefined, false, nextOrgId || null);
                    }}
                  >
                    {roleOrgAssignments.map((item) => (
                      <MenuItem key={`${item.roleId}:${item.orgId ?? ""}`} value={`${item.roleId}:${item.orgId ?? ""}`}>
                        {isSimplifiedUser ? permissionLabel(item.name) : item.name.replaceAll("_", " ")}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
                {branchOptions.length > 0 && (!isSimplifiedUser || branchOptions.length > 1) && selected && (
                  <TextField
                    select
                    size="small"
                    label="Branch"
                    value={searchParams.get("branch") ?? ""}
                    onChange={(event) => selectContext(selected.roleId, event.target.value, false, selected.orgId)}
                  >
                    {branchOptions.length > 1 && <MenuItem value="" disabled>Choose a branch</MenuItem>}
                    {branchOptions.map((item) => (
                      <MenuItem key={item.branchId} value={item.branchId ?? ""}>{item.branchName}</MenuItem>
                    ))}
                  </TextField>
                )}
              </Stack>
            )}
            {isSimplifiedUser && selected && roleOrgAssignments.length === 1 && branchOptions.length <= 1 && (
              <Box sx={{ px: 1.5, py: 1, mb: 1.5, borderRadius: 2, bgcolor: "action.hover" }}>
                <Typography variant="caption" color="text.secondary" display="block">
                  Using EdBook as {permissionLabel(selected.name)}
                </Typography>
                {selected.branchName && (
                  <Typography variant="body2" fontWeight={600} noWrap>
                    {selected.branchName}
                  </Typography>
                )}
              </Box>
            )}
            {navigation[selectedRole].map((item) => {
              const context = selected ? buildContextQuery(selected) : "";
              return (
                <ListItemButton
                  key={item.label}
                  onClick={(event) => {
                    if (getActiveDirtyLabel()) {
                      event.preventDefault();
                      navigateToHref(`${item.href}${context}`);
                    } else {
                      setMenuOpen(false);
                    }
                  }}
                  aria-label={item.label}
                  aria-current={section === item.href ? "page" : undefined}
                  component={Link}
                  href={`${item.href}${context}`}
                  selected={section === item.href}
                  sx={{
                    borderRadius: "10px", mb: 0.5,
                    ...(compact ? { py: 1.25, px: { xs: 1, sm: 1.5 }, color: "text.secondary", "&:hover": { bgcolor: "action.hover" } } : {}),
                    "&.Mui-selected": {
                      bgcolor: "primary.main", color: "primary.contrastText",
                      "&:hover": { bgcolor: "primary.dark" },
                      "& .MuiListItemIcon-root": { color: "inherit" },
                    },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 40, color: "inherit", justifyContent: "center" }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.label} />
                </ListItemButton>
              );
            })}
          </List>
        )}

        <Box sx={{ flexGrow: 1 }} />
        {email && (
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ px: { sm: 1 }, py: 1.5, mb: 0.5, overflow: "hidden" }}>
            <Avatar sx={{ width: 36, height: 36, fontSize: 15, bgcolor: "primary.main", color: "common.white", flexShrink: 0 }}>
              {email.charAt(0).toUpperCase()}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" noWrap>Signed in</Typography>
              <Typography variant="caption" color="text.secondary" noWrap>{email}</Typography>
            </Box>
          </Stack>
        )}
      </Box>
    </Box>
  );

  const openNotification = useCallback((item: NotificationTargetInput, fallbackQuery: string): string | null => {
    const link = typeof item.metadata?.link === "string" ? item.metadata.link : null;
    if (!link) return null;
    if (assignments.length === 0) {
      navigateToHref(notificationLink(link, fallbackQuery));
      return null;
    }
    const resolved = resolveNotificationNavigation({
      link,
      orgId: item.org_id,
      metadata: item.metadata,
      assignments,
      currentContext: selected ? { roleId: selected.roleId, orgId: selected.orgId, branchId: selected.branchId } : undefined,
      userKey,
    });
    if (resolved.status === "resolved") {
      navigateToHref(resolved.href);
      return null;
    }
    if (resolved.status === "ambiguous") {
      setPickerRequest({
        title: item.title || "Choose workspace",
        subtitle: "Select the branch or responsibility to open this notification.",
        candidates: resolved.candidates,
        onSelect: (assignment) => navigateToHref(resolved.buildHref(assignment), assignment),
      });
      return null;
    }
    return resolved.reason;
  }, [assignments, navigateToHref, selected, userKey]);

  const providerValue = useMemo(() => ({
    assignments,
    userKey,
    isMultiRole,
    selectedAssignment: selected,
    orgNames,
    navigateToTask,
    navigateToHref,
    openNotification,
    openContextSwitcher: () => setSwitcherOpen(true),
  }), [assignments, isMultiRole, navigateToHref, navigateToTask, openNotification, orgNames, selected, userKey]);

  return (
    <WorkspaceContextProvider value={providerValue}>
      <Box sx={{ display: "flex", minHeight: "100dvh", bgcolor: "background.default" }}>
        {mobile ? <Drawer open={menuOpen} onClose={() => setMenuOpen(false)}>{sidebar}</Drawer> : sidebar}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box component="header" sx={{
            position: "sticky", top: { xs: 8, sm: 12 }, zIndex: theme => theme.zIndex.appBar,
            display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 1,
            mt: { xs: 1, sm: 1.5 }, mx: { xs: 1.5, sm: 3, md: 4 },
            px: { xs: 1, sm: 2 }, py: 0.75,
            bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: 2,
            boxShadow: "0 4px 16px rgba(15, 23, 42, 0.10)",
          }}>
            <IconButton aria-label="Open navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}
              sx={{ display: { xs: "inline-flex", sm: "none" } }}><MenuOutlined /></IconButton>
            <BrandLogo size="sm" sx={{ mr: isMultiRole ? 0 : "auto" }} />
            {isMultiRole && (
              <Box sx={{ mr: "auto", minWidth: 0, display: "flex", alignItems: "center", ml: { xs: 0.25, sm: 1 } }}>
                <Chip
                  size="small"
                  variant="outlined"
                  icon={<SwapHorizOutlined fontSize="small" />}
                  label={currentContextLabel}
                  onClick={() => setSwitcherOpen(true)}
                  aria-label="Active workspace context"
                  sx={{
                    maxWidth: { xs: 185, sm: 320, md: 440 },
                    fontWeight: 600,
                    "& .MuiChip-label": { overflow: "hidden", textOverflow: "ellipsis" },
                  }}
                />
              </Box>
            )}
            <NotificationBell />
            <ProfileLink email={email} />
          </Box>
          <Box sx={{ pb: mobile && (isMultiRole || isSimplifiedUser) ? 8 : 0 }}>
            {children}
          </Box>
        </Box>

        {mobile && isMultiRole && (() => {
          const homeQuery = selected ? buildContextQuery(selected) : "";
          const navValue = isHomeRoute
            ? "home"
            : activeGroup ?? "more";
          const mobileItems = [
            {
              label: "Home",
              value: "home",
              icon: <HomeOutlined />,
              onClick: () => navigateToHref(`/dashboard${homeQuery}`),
            },
            ...(availableUnifiedGroups.map(({ group, icon }) => ({
              label: RESPONSIBILITY_META[group].shortLabel,
              value: group,
              icon,
              onClick: () => navigateToTask(`${group}:overview`),
            }))),
            {
              label: "More",
              value: "more",
              icon: <MoreHorizOutlined />,
              onClick: () => setMenuOpen(true),
            },
          ];
          return (
            <Paper
              elevation={6}
              sx={{
                position: "fixed",
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: theme => theme.zIndex.appBar,
                borderTop: "1px solid",
                borderColor: "divider",
              }}
            >
              <BottomNavigation showLabels value={navValue} aria-label="Mobile navigation">
                {mobileItems.map((item) => (
                  <BottomNavigationAction
                    key={item.value}
                    label={item.label}
                    value={item.value}
                    icon={item.icon}
                    onClick={item.onClick}
                  />
                ))}
              </BottomNavigation>
            </Paper>
          );
        })()}

        {mobile && !isMultiRole && isSimplifiedUser && (() => {
          const context = selected ? buildContextQuery(selected) : "";
          const classesHref = selected?.name === "teacher" ? "/classes" : "/my-classes";
          const navValue = isOrgAdmin
            ? (section === "/branches" || section === "/members" || section === "/org-page"
                ? section
                : section === "/dashboard" && !pathname.startsWith("/dashboard/profile")
                  ? "/dashboard"
                  : "more")
            : isBranchManager
            ? (section === "/students" || section === "/classes" || section === "/staff"
                ? section
                : section === "/dashboard" && !pathname.startsWith("/dashboard/profile")
                  ? "/dashboard"
                  : "more")
            : (section === classesHref ? classesHref
                : section === "/notifications" ? "/notifications"
                : pathname.startsWith("/dashboard/profile") ? "/dashboard/profile"
                : "/dashboard");
          const mobileItems = isOrgAdmin
            ? [
                { label: "Home", value: "/dashboard", icon: <HomeOutlined />, href: `/dashboard${context}` },
                { label: "Branches", value: "/branches", icon: <ApartmentOutlined />, href: `/branches${context}` },
                { label: "Staff", value: "/members", icon: <GroupsOutlined />, href: `/members${context}` },
                { label: "Website", value: "/org-page", icon: <PublicOutlined />, href: `/org-page${context}` },
                { label: "More", value: "more", icon: <MoreHorizOutlined />, onClick: () => setMenuOpen(true) },
              ]
            : isBranchManager
            ? [
                { label: "Home", value: "/dashboard", icon: <HomeOutlined />, href: `/dashboard${context}` },
                { label: "Students", value: "/students", icon: <BadgeOutlined />, href: `/students${context}` },
                { label: "Classes", value: "/classes", icon: <SchoolOutlined />, href: `/classes${context}` },
                { label: "Staff", value: "/staff", icon: <GroupsOutlined />, href: `/staff${context}` },
                { label: "More", value: "more", icon: <MoreHorizOutlined />, onClick: () => setMenuOpen(true) },
              ]
            : [
                { label: "Home", value: "/dashboard", icon: <HomeOutlined />, href: `/dashboard${context}` },
                { label: "My Classes", value: classesHref, icon: <SchoolOutlined />, href: `${classesHref}${context}` },
                { label: "Alerts", value: "/notifications", icon: <NotificationsOutlined />, href: `/notifications${context}` },
                { label: "Profile", value: "/dashboard/profile", icon: <PersonOutline />, href: `/dashboard/profile${context}` },
              ];
          return (
            <Paper
              elevation={6}
              sx={{
                position: "fixed",
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: theme => theme.zIndex.appBar,
                borderTop: "1px solid",
                borderColor: "divider",
              }}
            >
              <BottomNavigation showLabels value={navValue} aria-label="Mobile navigation">
                {mobileItems.map((item) => (
                  <BottomNavigationAction
                    key={item.label}
                    label={item.label}
                    value={item.value}
                    icon={item.icon}
                    {...(item.href ? { component: Link, href: item.href } : { onClick: item.onClick })}
                  />
                ))}
              </BottomNavigation>
            </Paper>
          );
        })()}
      </Box>

      {/* Branch / Assignment Picker Dialog */}
      <Dialog
        open={Boolean(pickerRequest)}
        onClose={() => setPickerRequest(null)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="assignment-picker-title"
      >
        <DialogTitle id="assignment-picker-title">
          {pickerRequest?.title ?? "Choose workspace"}
        </DialogTitle>
        <DialogContent dividers>
          {pickerRequest?.subtitle && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {pickerRequest.subtitle}
            </Typography>
          )}
          <List disablePadding>
            {(pickerRequest?.candidates ?? []).map((candidate) => (
              <ListItemButton
                key={assignmentKey(candidate)}
                divider
                onClick={() => {
                  const req = pickerRequest;
                  setPickerRequest(null);
                  req?.onSelect(candidate);
                }}
                sx={{ borderRadius: 1 }}
              >
                <ListItemText
                  primary={candidate.branchName ?? "Organisation level"}
                  secondary={permissionLabel(candidate.name)}
                />
              </ListItemButton>
            ))}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPickerRequest(null)}>Cancel</Button>
        </DialogActions>
      </Dialog>

      {/* Manual Context Switcher Dialog */}
      <Dialog
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="context-switcher-title"
      >
        <DialogTitle id="context-switcher-title">Switch workspace context</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Select the organisation, branch, or responsibility you want to work in.
          </Typography>
          <List disablePadding>
            {assignments.map((item) => {
              const isCurrent = selected ? assignmentKey(selected) === assignmentKey(item) : false;
              const orgLabel = item.orgId ? orgNames[item.orgId] : null;
              return (
                <ListItemButton
                  key={assignmentKey(item)}
                  selected={isCurrent}
                  divider
                  onClick={() => selectContext(item.roleId, item.branchId ?? undefined, false, item.orgId)}
                  sx={{ borderRadius: 1 }}
                >
                  <ListItemText
                    primary={permissionLabel(item.name)}
                    secondary={[orgLabel, item.branchName ?? "Organisation level"].filter(Boolean).join(" · ")}
                  />
                </ListItemButton>
              );
            })}
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSwitcherOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Unsaved Changes Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingLeaveAction)}
        onClose={() => setPendingLeaveAction(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="unsaved-nav-title"
      >
        <DialogTitle id="unsaved-nav-title">Discard unsaved changes?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            You have unsaved changes in {pendingLeaveAction?.label ?? "this page"}. Navigating away will discard them.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingLeaveAction(null)}>Stay</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              const action = pendingLeaveAction?.run;
              setPendingLeaveAction(null);
              action?.();
            }}
          >
            Discard &amp; continue
          </Button>
        </DialogActions>
      </Dialog>
    </WorkspaceContextProvider>
  );
}
