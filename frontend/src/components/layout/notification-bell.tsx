"use client";

import { useCallback, useEffect, useState, type ReactElement } from "react";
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
): Promise<{ items: NotificationItem[]; unreadCount: number }> {
  const path = tab === "unread" ? "notification?unreadOnly=true" : "notification";
  const list = await readApi<NotificationItem[]>(path);
  const items = Array.isArray(list) ? list : [];
  const unreadCount =
    tab === "unread" ? items.length : items.filter((entry) => !entry.is_read).length;
  return { items, unreadCount };
}

export function NotificationBell(): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const loadNotifications = useCallback(
    async (tab: "all" | "unread", showSpinner = false): Promise<void> => {
      if (showSpinner) setLoading(true);
      try {
        const next = await fetchNotificationState(tab);
        setItems(next.items);
        setUnreadCount(next.unreadCount);
      } catch {
        // Non-critical background poll; keep existing items on transient failure.
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const sync = async (): Promise<void> => {
      try {
        const next = await fetchNotificationState(filterTab);
        if (!active) return;
        setItems(next.items);
        setUnreadCount(next.unreadCount);
      } catch {
        // Non-critical background poll; keep existing items on transient failure.
      }
    };

    void sync();
    const interval = window.setInterval(() => {
      void sync();
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [filterTab]);

  const open = Boolean(anchorEl);

  const handleOpen = (event: React.MouseEvent<HTMLButtonElement>): void => {
    setAnchorEl(event.currentTarget);
    void loadNotifications(filterTab, items.length === 0);
  };

  const handleClose = (): void => {
    setAnchorEl(null);
  };

  const handleTabChange = (_event: React.SyntheticEvent, nextTab: "all" | "unread"): void => {
    setFilterTab(nextTab);
    void loadNotifications(nextTab, true);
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
      const query = searchParams.toString();
      handleClose();
      router.push(query ? `${link}?${query}` : link);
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
