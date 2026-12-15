export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface ApiContextHeaders {
  roleId?: string | null;
  orgId?: string | null;
  branchId?: string | null;
}

interface PendingRead {
  promise: Promise<unknown>;
  expiresAt: number;
}

const reads = new Map<string, PendingRead>();

function resolveContextHeaders(context?: ApiContextHeaders): ApiContextHeaders {
  if (context) return context;
  if (typeof window === "undefined") return {};
  const source = new URLSearchParams(window.location.search);
  return {
    roleId: source.get("role"),
    orgId: source.get("org"),
    branchId: source.get("branch"),
  };
}

export function captureActiveApiContext(): ApiContextHeaders {
  return resolveContextHeaders();
}

export function scopedReadKey(path: string, context?: ApiContextHeaders): string {
  const resolved = resolveContextHeaders(context);
  const scope = [resolved.roleId ?? "", resolved.orgId ?? "", resolved.branchId ?? ""].join(":");
  return `${scope}:${path}`;
}

export function clearApiReads(): void {
  reads.clear();
}

export function readCachedApi<T>(path: string, context?: ApiContextHeaders): Promise<T> | undefined {
  const entry = reads.get(scopedReadKey(path, context));
  return entry && entry.expiresAt > Date.now() ? entry.promise as Promise<T> : undefined;
}

export async function readApi<T>(path: string, maxAgeMs = 0, context?: ApiContextHeaders): Promise<T> {
  const resolved = resolveContextHeaders(context);
  const existing = readCachedApi<T>(path, resolved);
  if (existing) return existing;

  const key = scopedReadKey(path, resolved);
  const entry: PendingRead = { promise: request<T>(path, undefined, resolved), expiresAt: Infinity };
  reads.set(key, entry);
  try {
    const data = await entry.promise as T;
    entry.expiresAt = Date.now() + maxAgeMs;
    return data;
  } finally {
    if (reads.get(key) === entry) {
      if (entry.expiresAt === Infinity || maxAgeMs === 0) reads.delete(key);
      else setTimeout(() => { if (reads.get(key) === entry) reads.delete(key); }, maxAgeMs);
    }
  }
}

export async function api<T>(
  path: string,
  init?: RequestInit,
  invalidate?: readonly string[],
  context?: ApiContextHeaders,
): Promise<T> {
  const captured = resolveContextHeaders(context);
  if (!init) return readApi<T>(path, 0, captured);

  const keys = invalidate?.map((item) => scopedReadKey(item, captured));
  try {
    return await request<T>(path, init, captured);
  } finally {
    if (init.method && !["GET", "HEAD"].includes(init.method.toUpperCase())) {
      if (keys) for (const key of keys) reads.delete(key);
      else clearApiReads();
    }
  }
}

export async function fetchApiBlob(path: string, context?: ApiContextHeaders): Promise<Blob> {
  const headers = new Headers();
  const captured = resolveContextHeaders(context);
  for (const [name, value] of Object.entries({
    "x-active-role-id": captured.roleId,
    "x-active-org-id": captured.orgId,
    "x-active-branch-id": captured.branchId,
  })) {
    if (value) headers.set(name, value);
  }

  const response = await fetch(`/api/backend/${path.replace(/^\/+/, "")}`, {
    cache: "no-store",
    headers,
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
      ? body.message
      : "The file could not be opened.";
    throw new ApiError(message, response.status);
  }
  return response.blob();
}

async function request<T>(path: string, init?: RequestInit, context?: ApiContextHeaders): Promise<T> {
  const headers = new Headers(init?.headers);
  const resolved = resolveContextHeaders(context);
  const contextHeaders = {
    "x-active-role-id": resolved.roleId,
    "x-active-org-id": resolved.orgId,
    "x-active-branch-id": resolved.branchId,
  };
  for (const [name, value] of Object.entries(contextHeaders)) if (value) headers.set(name, value);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`/api/backend/${path.replace(/^\/+/, "")}`, {
    ...init,
    cache: "no-store",
    headers,
  });
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) clearApiReads();
    const message = typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
      ? body.message
      : "The request could not be completed.";
    throw new ApiError(message, response.status);
  }
  return body as T;
}

export function extractErrorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
