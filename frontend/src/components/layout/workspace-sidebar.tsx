"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import MenuOutlined from "@mui/icons-material/MenuOutlined";
import MenuOpenOutlined from "@mui/icons-material/MenuOpenOutlined";
import DashboardOutlined from "@mui/icons-material/DashboardOutlined";
import HomeOutlined from "@mui/icons-material/HomeOutlined";
import NotificationsOutlined from "@mui/icons-material/NotificationsOutlined";
import PersonOutline from "@mui/icons-material/PersonOutline";
import ApartmentOutlined from "@mui/icons-material/ApartmentOutlined";
import AccessTimeOutlined from "@mui/icons-material/AccessTimeOutlined";
import BadgeOutlined from "@mui/icons-material/BadgeOutlined";
import CalendarMonthOutlined from "@mui/icons-material/CalendarMonthOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import MenuBookOutlined from "@mui/icons-material/MenuBookOutlined";
import MoreHorizOutlined from "@mui/icons-material/MoreHorizOutlined";
import SchoolOutlined from "@mui/icons-material/SchoolOutlined";
import AdminPanelSettingsOutlined from "@mui/icons-material/AdminPanelSettingsOutlined";
import PublicOutlined from "@mui/icons-material/PublicOutlined";
import { Avatar, BottomNavigation, BottomNavigationAction, Box, Drawer, Paper, useMediaQuery, useTheme, IconButton, Tooltip, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { ProfileLink } from "@/components/profile-link";
import { NotificationBell } from "@/components/layout/notification-bell";
import { BrandLogo } from "@/components/layout/brand-logo";
import { permissionLabel } from "@/lib/formatters";
import type { Assignment } from "@/types/domain";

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

export function WorkspaceShell({ role, email, initiallyHidden, assignments, children }: {
  role: keyof typeof navigation;
  email?: string;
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
  const roleAssignments = useMemo(() => {
    const unique = new Map<string, Assignment>();
    for (const assignment of assignments) if (!unique.has(assignment.roleId)) unique.set(assignment.roleId, assignment);
    return [...unique.values()];
  }, [assignments]);
  const requestedRole = searchParams.get("role");
  const selected = assignments.find(item => item.roleId === requestedRole && (!item.branchId || item.branchId === searchParams.get("branch")))
    ?? assignments.find(item => item.roleId === requestedRole) ?? assignments[0];
  const selectedRole = selected?.name === "super_admin" ? "super" : selected?.name === "org_admin" ? "organisation"
    : selected?.name === "branch_manager" ? "branch"
    : selected?.name === "teacher" ? "teacher"
    : selected?.name === "student" ? "student" : role;
  const isBranchManager = selected?.name === "branch_manager";
  const isOrgAdmin = selected?.name === "org_admin";
  const isSimplifiedUser = selected?.name === "teacher" || selected?.name === "student" || isBranchManager || isOrgAdmin;
  const branchOptions = selected ? assignments.filter(item => item.roleId === selected.roleId && item.branchId) : [];
  useEffect(() => {
    if (!requestedRole && selected) selectContext(selected.roleId, selected.branchId ?? undefined, true);
  // The selected assignment is loaded asynchronously, then normalized into the URL once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedRole, selected?.roleId]);
  const toggleLabel = hidden ? "Show sidebar" : "Hide sidebar";
  const compact = selectedRole === "organisation";
  let section = "/" + pathname.split("/")[1];
  if (selectedRole === "branch" && section === "/branches") section = "/dashboard";
  if (selectedRole === "super" && section === "/dashboard") section = "/organisations";

  function selectContext(roleId: string, branchId?: string, preservePath = false): void {
    const eligible = assignments.filter(item => item.roleId === roleId && item.branchId);
    const validBranchId = branchId && eligible.some(item => item.branchId === branchId) ? branchId : undefined;
    const match = assignments.find(item => item.roleId === roleId && (!validBranchId || item.branchId === validBranchId))
      ?? assignments.find(item => item.roleId === roleId);
    if (!match) return;
    const params = new URLSearchParams(preservePath ? searchParams.toString() : "");
    params.set("role", match.roleId);
    if (match.orgId) params.set("org", match.orgId);
    else params.delete("org");
    const chosenBranch = validBranchId ? match.branchId : eligible.length === 1 ? eligible[0].branchId : null;
    if (chosenBranch) params.set("branch", chosenBranch);
    else params.delete("branch");
    localStorage.setItem(`cm_context_${roleId}`, chosenBranch ?? "");
    const targetPath = "/dashboard";
    setMenuOpen(false);
    if (preservePath) router.replace(`${pathname}?${params.toString()}`);
    else router.push(`${targetPath}?${params.toString()}`);
  }

  function toggleSidebar(): void {
    document.cookie = `cm_sidebar_hidden=${hidden ? "0" : "1"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setHidden(!hidden);
  }

  const expanded = mobile || !hidden;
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
        <List disablePadding>
          {roleAssignments.length > 0 && !(isSimplifiedUser && roleAssignments.length === 1 && branchOptions.length <= 1) && (
            <Stack spacing={1.5} sx={{ mb: 2 }}>
              {(!isSimplifiedUser || roleAssignments.length > 1) && (
                <TextField select size="small" label={isSimplifiedUser ? "Using EdBook as" : "Acting role"} value={selected?.roleId ?? ""}
                  onChange={event => selectContext(event.target.value, localStorage.getItem(`cm_context_${event.target.value}`) ?? undefined)}>
                  {roleAssignments.map(item => <MenuItem key={item.roleId} value={item.roleId}>{isSimplifiedUser ? permissionLabel(item.name) : item.name.replaceAll("_", " ")}</MenuItem>)}
                </TextField>
              )}
              {branchOptions.length > 0 && (!isSimplifiedUser || branchOptions.length > 1) && (
                <TextField select size="small" label="Branch" value={searchParams.get("branch") ?? ""}
                  onChange={event => selectContext(selected.roleId, event.target.value)}>
                  {branchOptions.length > 1 && <MenuItem value="" disabled>Choose a branch</MenuItem>}
                  {branchOptions.map(item => <MenuItem key={item.branchId} value={item.branchId ?? ""}>{item.branchName}</MenuItem>)}
                </TextField>
              )}
            </Stack>
          )}
          {isSimplifiedUser && selected && roleAssignments.length === 1 && branchOptions.length <= 1 && (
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
            const context = selected ? `?role=${selected.roleId}${selected.orgId ? `&org=${selected.orgId}` : ""}${selected.branchId ? `&branch=${selected.branchId}` : ""}` : "";
            return (
            <ListItemButton
              key={item.label}
              onClick={() => setMenuOpen(false)}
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
          );})}
        </List>
        <Box sx={{ flexGrow: 1 }} />
        {email && <Stack direction="row" spacing={1.25} alignItems="center" sx={{ px: { sm: 1 }, py: 1.5, mb: 0.5, overflow: "hidden" }}>
          <Avatar sx={{ width: 36, height: 36, fontSize: 15, bgcolor: "primary.main", color: "common.white", flexShrink: 0 }}>{email.charAt(0).toUpperCase()}</Avatar>
          <Box sx={{ minWidth: 0 }}><Typography variant="subtitle2" noWrap>Signed in</Typography><Typography variant="caption" color="text.secondary" noWrap>{email}</Typography></Box>
        </Stack>}
      </Box>
    </Box>
  );

  return (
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
          <BrandLogo size="sm" sx={{ mr: "auto" }} />
          <NotificationBell />
          <ProfileLink email={email} />
        </Box>
        <Box sx={{ pb: mobile && isSimplifiedUser ? 8 : 0 }}>
          {children}
        </Box>
      </Box>
      {mobile && isSimplifiedUser && (() => {
        const context = selected ? `?role=${selected.roleId}${selected.orgId ? `&org=${selected.orgId}` : ""}${selected.branchId ? `&branch=${selected.branchId}` : ""}` : "";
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
  );
}
