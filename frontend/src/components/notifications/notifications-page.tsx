"use client";

import { useState, type ReactElement } from "react";
import { notificationLink } from "@/lib/notification-link";
import { useWorkspaceContext } from "@/lib/active-context";
import { useRouter, useSearchParams } from "next/navigation";
import DoneAllOutlined from "@mui/icons-material/DoneAllOutlined";
import NotificationsNoneOutlined from "@mui/icons-material/NotificationsNoneOutlined";
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { PageHeader } from "@/components/common/page-header";
import { PanelLoading } from "@/components/common/panel-loading";
import { EmptyState } from "@/components/common/empty-state";
import { formatNotificationTime } from "@/components/layout/notification-bell";
import { extractErrorMessage } from "@/lib/api";
import { useNotifications } from "@/lib/notifications-context";
import type { NotificationItem } from "@/lib/notification-store";

export function NotificationsPage(): ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useWorkspaceContext();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [actionError, setActionError] = useState<string | null>(null);

  const { store, snapshot, list } = useNotifications(tab, true);
  const items = list?.items ?? [];
  const error = snapshot.error;
  const hasUnread = snapshot.count > 0;

  const handleMarkRead = async (item: NotificationItem): Promise<void> => {
    setActionError(null);
    try { await store.markRead(item); }
    catch (reason: unknown) { setActionError(extractErrorMessage(reason, "Could not mark notification as read.")); }

    const link = typeof item.metadata?.link === "string" ? item.metadata.link : null;
    if (link) {
      if (workspace) {
        const err = workspace.openNotification(item, searchParams.toString());
        if (err) setActionError(err);
        return;
      }
      router.push(notificationLink(link, searchParams.toString()));
    }
  };

  const handleMarkAllRead = async (): Promise<void> => {
    setActionError(null);
    try { await store.markRead(); }
    catch (reason: unknown) { setActionError(extractErrorMessage(reason, "Could not mark all notifications as read.")); }
  };

  return (
    <Box component="main" sx={{ flex: 1, minWidth: 0, maxWidth: 960, mx: "auto", p: { xs: 2, md: 5 } }}>
      <PageHeader
        title="Notifications"
        subtitle="View all in-app notifications or filter by unread items."
        action={
          hasUnread ? (
            <Button
              variant="outlined"
              size="small"
              startIcon={<DoneAllOutlined />}
              onClick={() => void handleMarkAllRead()}
            >
              Mark all read
            </Button>
          ) : undefined
        }
      />

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {actionError && <Alert severity="error" sx={{ mb: 2 }}>{actionError}</Alert>}

      <Paper variant="outlined" sx={{ borderRadius: "12px", overflow: "hidden" }}>
        <Tabs
          value={tab}
          onChange={(_e, next: "all" | "unread") => setTab(next)}
          aria-label="Notifications page filter"
          sx={{ px: 2, borderBottom: 1, borderColor: "divider" }}
        >
          <Tab label="All notifications" value="all" sx={{ textTransform: "none" }} />
          <Tab label="Unread only" value="unread" sx={{ textTransform: "none" }} />
        </Tabs>

        {!list && !error ? (
          <PanelLoading padding={6} />
        ) : items.length === 0 ? (
          <Box sx={{ p: 4 }}>
            <EmptyState
              icon={<NotificationsNoneOutlined color="disabled" sx={{ fontSize: 40 }} />}
              title={tab === "unread" ? "No unread notifications" : "No notifications yet"}
              description={
                tab === "unread"
                  ? "You are all caught up. Switch to All notifications to see read items."
                  : "New updates such as uploaded study materials will appear here."
              }
            />
          </Box>
        ) : (
          <List disablePadding>
            {items.map((item, index) => (
              <Box key={item.id}>
                <ListItemButton
                  onClick={() => void handleMarkRead(item)}
                  alignItems="flex-start"
                  sx={{
                    px: 3,
                    py: 2,
                    bgcolor: item.is_read ? "transparent" : "action.hover",
                  }}
                >
                  <Box
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      bgcolor: item.is_read ? "transparent" : "primary.main",
                      mt: 1,
                      mr: 2,
                      flexShrink: 0,
                    }}
                  />
                  <ListItemText
                    slotProps={{ secondary: { component: "div" } }}
                    primary={
                      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <Typography variant="subtitle1" fontWeight={item.is_read ? 500 : 700}>
                          {item.title || "Notification"}
                        </Typography>
                        <Chip
                          label={item.is_read ? "Read" : "Unread"}
                          size="small"
                          color={item.is_read ? "default" : "primary"}
                          variant={item.is_read ? "outlined" : "filled"}
                        />
                      </Stack>
                    }
                    secondary={
                      <Stack spacing={0.5} sx={{ mt: 0.5 }}>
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
        {list?.more && <Button onClick={() => void store.load(tab, true)}>Load more</Button>}
      </Paper>
    </Box>
  );
}
