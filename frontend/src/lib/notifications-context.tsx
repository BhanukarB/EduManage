"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { useWorkspaceContext } from "./active-context";
import { NotificationStore, type NotificationFilter } from "./notification-store";

const Notifications = createContext<NotificationStore | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }): ReactElement {
  const workspace = useWorkspaceContext();
  const user = workspace?.userKey;
  const { roleId, orgId, branchId } = workspace?.selectedAssignment ?? {};
  const store = useMemo(() => new NotificationStore({ roleId, orgId, branchId }, Boolean(user && roleId)),
    [user, roleId, orgId, branchId]);
  useEffect(() => {
    const clear = (): void => store.clearSession();
    const onStorage = (event: StorageEvent): void => {
      if (event.key === "cm_logout") {
        clear();
        window.location.reload();
      }
    };
    window.addEventListener("cm-logout", clear);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("cm-logout", clear);
      window.removeEventListener("storage", onStorage);
    };
  }, [store]);
  return <Notifications.Provider value={store}>{children}</Notifications.Provider>;
}

interface NotificationView {
  store: NotificationStore;
  snapshot: ReturnType<NotificationStore["snapshot"]>;
  list: ReturnType<NotificationStore["list"]>;
}

export function useNotifications(filter: NotificationFilter, open: boolean): NotificationView {
  const store = useContext(Notifications);
  if (!store) throw new Error("Notifications require a workspace");
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useEffect(() => open ? store.view(filter) : undefined, [open, filter, store]);
  return { store, snapshot, list: store.list(filter) };
}
