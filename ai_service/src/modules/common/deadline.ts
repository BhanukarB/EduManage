import { AsyncLocalStorage } from 'node:async_hooks';

export const deadline = new AsyncLocalStorage<number>();
export class DeadlineReached extends Error {}
export function remainingTimeout(limit: number): number {
  const end = deadline.getStore();
  if (end === undefined) return limit;
  const left = end - Date.now();
  if (left <= 0) throw new DeadlineReached('Ingestion time budget exhausted');
  return Math.min(limit, left);
}
