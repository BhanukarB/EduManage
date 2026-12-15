const RECONCILE_AFTER = 30 * 24 * 60 * 60_000;

export function registrationIsCurrent(
  token: string,
  user: string,
  previousToken: string | null,
  previousUser: string | null,
  registeredAt: number,
  now = Date.now(),
): boolean {
  return token === previousToken && user === previousUser &&
    registeredAt > 0 && registeredAt <= now && now - registeredAt < RECONCILE_AFTER;
}
