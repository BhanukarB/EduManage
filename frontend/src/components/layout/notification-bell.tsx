"use client";

import { useEffect, useState, type ReactElement } from "react";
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
import { requestAndRegisterFcmToken } from "@/lib/firebase-messaging";
import { useNotifications } from "@/lib/notifications-context";
import type { NotificationItem } from "@/lib/notification-store";

export function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function NotificationBell(): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useWorkspaceContext();
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [navNotice, setNavNotice] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const open = Boolean(anchorEl);
  const { store, snapshot, list } = useNotifications(filterTab, open);
  const items = list?.items ?? [];
  const loading = !list && !snapshot.error;
  const unreadCount = snapshot.count;
  const user = workspace?.userKey;
  const [pushPermission, setPushPermission] = useState<NotificationPermission | "unsupported">("granted");
  const [registered, setRegistered] = useState(false);
  const [pushError, setPushError] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const check = (): void => {
      if (document.visibilityState !== "visible") return;
      void requestAndRegisterFcmToken(user).then(result => {
        if (!active) return;
        setRegistered(result.registered);
        setPushPermission(result.permission);
        setPushError(false);
      }).catch(() => { if (active) { setRegistered(false); setPushError(true); } });
    };
    check();
    let permissionStatus: PermissionStatus | undefined;
    void navigator.permissions?.query({ name: "notifications" }).then(status => {
      if (!active) return;
      permissionStatus = status;
      status.addEventListener("change", check);
    }).catch(() => {});
    const timer = window.setInterval(check, 24 * 60 * 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      active = false;
      permissionStatus?.removeEventListener("change", check);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [user]);

  useEffect(() => {
    const interval = store.setPushAvailable(registered);
    let poll: number | undefined;
    let burst: number | undefined;
    const visible = (): void => {
      window.clearInterval(poll);
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      store.refresh();
      poll = window.setInterval(() => { void store.load("count"); }, interval);
    };
    const message = (event: MessageEvent): void => {
      if (event.data?.type !== "edbook-notifications" || burst !== undefined) return;
      burst = window.setTimeout(() => { burst = undefined; store.refresh(true); }, 100);
    };
    visible();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    window.addEventListener("offline", visible);
    navigator.serviceWorker?.addEventListener("message", message);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(burst);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
      window.removeEventListener("offline", visible);
      navigator.serviceWorker?.removeEventListener("message", message);
    };
  }, [registered, store]);

  const handleEnablePush = async (): Promise<void> => {
    try {
      if (!user) return;
      const result = await requestAndRegisterFcmToken(user, true);
      setRegistered(result.registered);
      setPushPermission(result.permission);
      setPushError(false);
    } catch {
      setPushError(true);
    }
  };

  const handleOpen = (event: React.MouseEvent<HTMLButtonElement>): void => {
    setAnchorEl(event.currentTarget);
    setNavNotice(null);
  };

  const handleClose = (): void => {
    setAnchorEl(null);
  };

  const handleTabChange = (_event: React.SyntheticEvent, nextTab: "all" | "unread"): void => {
    setFilterTab(nextTab);
  };

  const handleItemClick = async (item: NotificationItem): Promise<void> => {
    if (!item.is_read) {
      try { await store.markRead(item); }
      catch { setNavNotice("Could not mark notification as read."); }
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
    try { await store.markRead(); }
    catch { setNavNotice("Could not mark all notifications as read."); }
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
        {(navNotice || snapshot.error) && (
          <Typography variant="caption" color="error" sx={{ display: "block", px: 2, pt: 1 }}>
            {navNotice || snapshot.error}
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
