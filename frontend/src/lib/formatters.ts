const ORG_TYPE_LABEL: Record<number, string> = { 1: "School", 2: "Coaching" };

export function orgTypeLabel(type: number): string {
  return ORG_TYPE_LABEL[type] ?? `Type ${type}`;
}

export function statusLabel(status: number): string {
  return status === 1 ? "Active" : "Inactive";
}

export function permissionLabel(permission: string): string {
  return permission.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatPersonName(person: {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
}, fallback = ""): string {
  const full = [person.firstName, person.middleName, person.lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return full || fallback;
}

export function sessionLabel(session: {
  id: string;
  sessionName?: string | null;
  name?: string;
  status?: number;
}): string {
  const base = session.sessionName?.trim() || session.name?.trim() || session.id;
  if (session.status === undefined) return base;
  return `${base} (${statusLabel(session.status)})`;
}

export function formatSchedule(startTime?: string | null, endTime?: string | null, fallback = "—"): string {
  if (!startTime || !endTime) return fallback;
  return `${startTime.slice(0, 5)} – ${endTime.slice(0, 5)}`;
}

export function formatDateLabel(value?: string | null): string | null {
  if (!value) return null;
  return value.length >= 10 ? value.slice(0, 10) : value;
}

export function formatStubTitle(stub: string): string {
  return stub
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatAddress(address?: Record<string, unknown> | null, fallback = ""): string {
  if (!address) return fallback;
  const parts = Object.values(address)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
  return parts.length > 0 ? parts.join(", ") : fallback;
}
