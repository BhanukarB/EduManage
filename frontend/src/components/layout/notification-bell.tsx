"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { notificationLink } from "@/lib/notification-link";
import { useWorkspaceContext } from "@/lib/active-context";
import { useRouter, useSearchParams } from "next/navigation";
import NotificationsOutlined from "@mui/icons-material/NotificationsOutlined";
import DoneAllOutlined from "@mui/icons-material/DoneAllOutlined";
import OpenInNewOutlined from "@mui/icons-material/OpenInNewOutlined";
import {
  Badge,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Popover,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from "@mui/material";
import { api, readApi } from "@/lib/api";
import {
  requestAndRegisterFcmToken,

} from "@/lib/firebase-messaging";

export interface NotificationItem {
  id: string;
  org_id: string;
  recipient_user_id: string;
  title: string | null;
  message: string;
  metadata: Record<string, unknown> | null;
  notification_type: number;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

async function fetchNotificationState(
  tab: "all" | "unread",
  context?: { roleId?: string | null; orgId?: string | null; branchId?: string | null },
): Promise<{ items: NotificationItem[]; unreadCount: number }> {
  const path = tab === "unread" ? "notification?unreadOnly=true" : "notification";
  const list = await readApi<NotificationItem[]>(path, 0, context);
  const items = Array.isArray(list) ? list : [];
  const unreadCount =
    tab === "unread" ? items.length : items.filter((entry) => !entry.is_read).length;
  return { items, unreadCount };
}

export function NotificationBell(): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useWorkspaceContext();
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [navNotice, setNavNotice] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | "unsupported">("granted");

  const latestRead = useRef(0);
  const activeContext = workspace?.selectedAssignment
    ? {
        roleId: workspace.selectedAssignment.roleId,
        orgId: workspace.selectedAssignment.orgId,
        branchId: workspace.selectedAssignment.branchId,
      }
    : undefined;
  const activeRoleId = activeContext?.roleId ?? null;
  const activeOrgId = activeContext?.orgId ?? null;
  const activeBranchId = activeContext?.branchId ?? null;

  const activeContextKey = `${activeRoleId ?? ""}:${activeOrgId ?? ""}:${activeBranchId ?? ""}`;
  const prevContextKey = useRef(activeContextKey);
  useEffect(() => {
    if (prevContextKey.current !== activeContextKey) {
      prevContextKey.current = activeContextKey;
      setItems([]);
      setUnreadCount(0);
      setNavNotice(null);
    }
  }, [activeContextKey]);

  const loadNotifications = useCallback(
    async (tab: "all" | "unread", showSpinner = false): Promise<void> => {
      if (workspace && !activeRoleId) return;
      const revision = ++latestRead.current;
      if (showSpinner) setLoading(true);
      try {
        const next = await fetchNotificationState(tab, activeRoleId ? {
          roleId: activeRoleId,
          orgId: activeOrgId,
          branchId: activeBranchId,
        } : undefined);
        if (revision !== latestRead.current) return;
        setItems(next.items);
        setUnreadCount(next.unreadCount);
      } catch {
        // Non-critical background poll; keep existing items on transient failure.
      } finally {
        if (revision === latestRead.current) setLoading(false);
      }
    },
    [workspace, activeRoleId, activeOrgId, activeBranchId],
  );

  const open = Boolean(anchorEl);

  const [pushError, setPushError] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      if (document.visibilityState !== "visible") return;
      void loadNotifications(filterTab);
      void requestAndRegisterFcmToken().then((result) => {
        if (active) {
          setPushPermission(result.permission);
          setPushError(false);
        }
      }).catch(() => {
        if (active) setPushError(true);
      });
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.data?.type === "edbook-notifications") void loadNotifications(filterTab);
    };
    refresh();
    const timer = window.setInterval(() => { void loadNotifications(filterTab); }, 30_000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      active = false;
      latestRead.current++;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [filterTab, loadNotifications]);

  const handleEnablePush = async (): Promise<void> => {
    try {
      const result = await requestAndRegisterFcmToken(true);
      setPushPermission(result.permission);
      setPushError(false);
    } catch {
      setPushError(true);
    }
  };

  const handleOpen = (event: React.MouseEvent<HTMLButtonElement>): void => {
    setAnchorEl(event.currentTarget);
    void loadNotifications(filterTab, items.length === 0);
  };

  const handleClose = (): void => {
    setAnchorEl(null);
  };

  const handleTabChange = (_event: React.SyntheticEvent, nextTab: "all" | "unread"): void => {
    setFilterTab(nextTab);

  };

  const handleItemClick = async (item: NotificationItem): Promise<void> => {
    if (!item.is_read) {
      setUnreadCount((count) => Math.max(0, count - 1));
      setItems((prev) =>
        filterTab === "unread"
          ? prev.filter((entry) => entry.id !== item.id)
          : prev.map((entry) => (entry.id === item.id ? { ...entry, is_read: true } : entry)),
      );
      try {
        await api<NotificationItem>(`notification/${item.id}/read`, { method: "PATCH" });
      } catch {
        // Ignore transient mark-read failure
      }
    }

    const link = typeof item.metadata?.link === "string" ? item.metadata.link : null;
    if (link) {
      setNavNotice(null);
      if (workspace) {
        const err = workspace.openNotification(item, searchParams.toString());
        if (err) setNavNotice(err);
        else handleClose();
        return;
      }
      handleClose();
      router.push(notificationLink(link, searchParams.toString()));
    }
  };

  const handleMarkAllRead = async (): Promise<void> => {
    setUnreadCount(0);
    setItems((prev) =>
      filterTab === "unread"
        ? []
        : prev.map((entry) => ({ ...entry, is_read: true })),
    );
    try {
      await api<{ updated: number }>("notification/read-all", { method: "PATCH" });
    } catch {
      void loadNotifications(filterTab, false);
    }
  };

  const handleViewAll = (): void => {
    const query = searchParams.toString();
    handleClose();
    router.push(query ? `/notifications?${query}` : "/notifications");
  };

  return (
    <>
      <Tooltip title="Notifications">
        <IconButton
          aria-label="Notifications"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={handleOpen}
          sx={{ color: "text.secondary" }}
        >
          <Badge badgeContent={unreadCount} color="error" max={99}>
            <NotificationsOutlined />
          </Badge>
        </IconButton>
      </Tooltip>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: { width: { xs: 330, sm: 400 }, maxHeight: 500, borderRadius: 2, mt: 1 },
          },
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ px: 2, pt: 1.5, pb: 0.5 }}
        >
          <Typography variant="subtitle1" fontWeight={700}>
            Notifications
          </Typography>
          {unreadCount > 0 && (
            <Button
              size="small"
              startIcon={<DoneAllOutlined fontSize="small" />}
              onClick={() => void handleMarkAllRead()}
            >
              Mark all read
            </Button>
          )}
        </Stack>

        <Tabs
          value={filterTab}
          onChange={handleTabChange}
          aria-label="Notification filter"
          sx={{ px: 2, minHeight: 38, borderBottom: 1, borderColor: "divider" }}
        >
          <Tab label="All" value="all" sx={{ minHeight: 38, py: 0.5, textTransform: "none" }} />
          <Tab
            label={`Unread (${unreadCount})`}
            value="unread"
            sx={{ minHeight: 38, py: 0.5, textTransform: "none" }}
          />
        </Tabs>

        {(pushPermission === "denied" || pushPermission === "unsupported") && (
          <Typography sx={{ px: 2, py: 1 }} variant="body2">
            {pushPermission === "denied" ? "Push is blocked in your browser settings." : "Push is unavailable here. On iPhone or iPad, open EdBook from the Home Screen."}
          </Typography>
        )}
        {(pushPermission === "default" || pushError) && (
          <Box
            sx={{
              px: 2,
              py: 1,
              bgcolor: "action.hover",
              borderBottom: 1,
              borderColor: "divider",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1,
            }}
          >
            <Typography variant="caption" color="text.secondary">
              {pushError ? "Could not register this browser for alerts." : "Enable browser push notifications for instant alerts."}
            </Typography>
            <Button size="small" variant="contained" onClick={() => void handleEnablePush()}>
              {pushError ? "Retry" : "Enable"}
            </Button>
          </Box>
        )}

        {loading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress size={24} />
          </Box>
        ) : items.length === 0 ? (
          <Box sx={{ px: 2, py: 4, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary">
              {filterTab === "unread" ? "No unread notifications." : "No notifications yet."}
            </Typography>
          </Box>
        ) : (
          <List disablePadding sx={{ maxHeight: 320, overflowY: "auto" }}>
            {items.map((item, index) => (
              <Box key={item.id}>
                <ListItemButton
                  onClick={() => void handleItemClick(item)}
                  alignItems="flex-start"
                  sx={{
                    px: 2,
                    py: 1.25,
                    bgcolor: item.is_read ? "transparent" : "action.hover",
                  }}
                >
                  <Box
                    sx={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      bgcolor: item.is_read ? "transparent" : "primary.main",
                      mt: 1,
                      mr: 1.5,
                      flexShrink: 0,
                    }}
                  />
                  <ListItemText
                    slotProps={{ secondary: { component: "div" } }}
                    primary={
                      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <Typography variant="subtitle2" fontWeight={item.is_read ? 500 : 700}>
                          {item.title || "Notification"}
                        </Typography>
                        {item.is_read && (
                          <Chip label="Read" size="small" variant="outlined" sx={{ height: 20, fontSize: "0.7rem" }} />
                        )}
                      </Stack>
                    }
                    secondary={
                      <Stack spacing={0.5} sx={{ mt: 0.25 }}>
                        <Typography variant="body2" color="text.secondary">
                          {item.message}
                        </Typography>
                        <Typography variant="caption" color="text.disabled">
                          {formatNotificationTime(item.created_at)}
                        </Typography>
                      </Stack>
                    }
                  />
                </ListItemButton>
                {index < items.length - 1 && <Divider component="li" />}
              </Box>
            ))}
          </List>
        )}

        <Divider />
        {navNotice && (
          <Typography variant="caption" color="error" sx={{ display: "block", px: 2, pt: 1 }}>
            {navNotice}
          </Typography>
        )}
        <Box sx={{ p: 1, display: "flex", justifyContent: "center" }}>
          <Button
            size="small"
            endIcon={<OpenInNewOutlined fontSize="small" />}
            onClick={handleViewAll}
          >
            View all notifications
          </Button>
        </Box>
      </Popover>
    </>
  );
}
