// Preserve the active workspace context when following a notification.
export function notificationLink(link: string, query: string): string {
  try {
    const target = new URL(link, window.location.origin);
    if (target.origin !== window.location.origin || !target.pathname.startsWith("/") || target.pathname.startsWith("//")) {
      return "/notifications";
    }
    for (const [name, value] of new URLSearchParams(query)) {
      if (!target.searchParams.has(name)) target.searchParams.set(name, value);
    }
    return target.pathname + target.search + target.hash;
  } catch {
    return "/notifications";
  }
}
