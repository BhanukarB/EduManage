import { api, ApiError, type ApiContextHeaders } from "./api";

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

export type NotificationFilter = "all" | "unread";
type Resource = NotificationFilter | "count";

interface ListPage {
  items: NotificationItem[];
  more: boolean;
}

interface Snapshot {
  count: number;
  all?: ListPage;
  unread?: ListPage;
  error?: string;
}

const PAGE_SIZE = 40;

export class NotificationStore {
  private state: Snapshot = { count: 0 };
  private listeners = new Set<() => void>();
  private viewers = new Map<symbol, NotificationFilter>();
  private pending = new Map<Resource, Promise<void>>();
  private fresh = new Map<Resource, number>();
  private failures = new Map<Resource, { attempts: number; retryAt: number }>();
  private revision = 0;
  private writes = 0;
  private reconcileAfterWrite = false;
  private interval = 120_000;

  setPushAvailable(registered: boolean): number {
    this.interval = registered ? 300_000 : 120_000;
    return this.interval;
  }

  constructor(private context: ApiContextHeaders, private enabled: boolean) {}

  snapshot = (): Snapshot => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(next: Snapshot): void {
    this.state = next;
    this.listeners.forEach(listener => listener());
  }

  clearSession(): void {
    this.enabled = false;
    this.revision++;
    this.fresh.clear();
    this.publish({ count: 0 });
  }

  view(filter: NotificationFilter): () => void {
    const id = Symbol();
    this.viewers.set(id, filter);
    void this.load(filter);
    return () => { this.viewers.delete(id); };
  }

  list(filter: NotificationFilter): ListPage | undefined {
    if (filter === "unread" && this.state.all && !this.state.all.more && !this.state.unread) {
      return { items: this.state.all.items.filter(item => !item.is_read), more: false };
    }
    return this.state[filter];
  }

  refresh(event = false): void {
    if (event) {
      if (this.writes) this.reconcileAfterWrite = true;
      this.revision++;
      this.fresh.clear();
    }
    void this.load("count");
    new Set(this.viewers.values()).forEach(filter => { void this.load(filter); });
  }

  load(resource: Resource, append = false): Promise<void> {
    if (resource === "unread" && this.state.all && !this.state.all.more && !this.state.unread) {
      return this.load("all");
    }
    const pending = this.pending.get(resource);
    if (pending) return pending;
    const now = Date.now();
    const last = this.fresh.get(resource);
    if (!this.enabled || this.writes || (this.failures.get(resource)?.retryAt ?? 0) > now ||
        (!append && last !== undefined && now - last < this.interval)) return Promise.resolve();
    const revision = this.revision;
    const request = this.fetch(resource, append, revision, now).catch((error: unknown) => {
      if (revision !== this.revision) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        this.revision++;
        this.fresh.clear();
        this.publish({ count: 0, error: "Notifications are unavailable for this workspace." });
      }
      const attempts = (this.failures.get(resource)?.attempts ?? 0) + 1;
      this.failures.set(resource, { attempts, retryAt: Date.now() + Math.min(300_000, 5000 * 2 ** (attempts - 1)) });
      this.publish({ ...this.state, error: this.state.error ?? "Could not load notifications." });
    }).finally(() => {
      this.pending.delete(resource);
      if (revision !== this.revision && !this.writes) this.refresh();
    });
    this.pending.set(resource, request);
    return request;
  }

  private async fetch(resource: Resource, append: boolean, revision: number, started: number): Promise<void> {
    const get = { method: "GET" };
    let next: Partial<Snapshot>;
    if (resource === "count") {
      next = await api<{ count: number }>("notification/unread-count", get, undefined, this.context);
    } else {
      const previous = append ? this.state[resource]?.items ?? [] : [];
      const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(previous.length) });
      if (resource === "unread") query.set("unreadOnly", "true");
      const rows = await api<NotificationItem[]>(`notification?${query}`, get, undefined, this.context);
      const merged = new Map([...previous, ...rows].map(item => [item.id, item]));
      next = { [resource]: { items: [...merged.values()], more: rows.length === PAGE_SIZE } };
    }
    if (revision !== this.revision) return;
    const countChanged = resource === "count" && this.fresh.has("count") && this.state.count !== next.count;
    if (countChanged) {
      this.fresh.delete("all");
      this.fresh.delete("unread");
    }
    this.fresh.set(resource, started);
    this.failures.delete(resource);
    this.publish({ ...this.state, ...next, error: this.failures.size ? this.state.error : undefined });
    if (countChanged) new Set(this.viewers.values()).forEach(filter => { void this.load(filter); });
  }

  async markRead(item?: NotificationItem): Promise<void> {
    if (!this.enabled || item?.is_read) return;
    if (this.pending.size) this.reconcileAfterWrite = true;
    const previous = this.state;
    const revision = ++this.revision;
    this.writes++;
    const next = { ...this.state, count: item ? Math.max(0, this.state.count - 1) : 0 };
    if (next.all) next.all = { ...next.all, items: next.all.items.map(row =>
      !item || row.id === item.id ? { ...row, is_read: true } : row) };
    if (next.unread) next.unread = item
      ? { ...next.unread, items: next.unread.items.filter(row => row.id !== item.id) }
      : { items: [], more: false };
    this.publish(next);
    try {
      await api(item ? `notification/${item.id}/read` : "notification/read-all", { method: "PATCH" }, [], this.context);
    } catch (error: unknown) {
      this.reconcileAfterWrite = true;
      if (this.revision === revision && this.writes === 1) this.publish(previous);
      throw error;
    } finally {
      this.writes--;
      if (!this.writes && this.reconcileAfterWrite) {
        this.reconcileAfterWrite = false;
        this.refresh(true);
      }
    }
  }
}
