"use client";

import { useSearchParams } from "next/navigation";

export function useActiveContextQuery(): string {
  const params = useSearchParams();
  const context = new URLSearchParams();
  for (const key of ["role", "org", "branch"]) {
    const value = params.get(key);
    if (value) context.set(key, value);
  }
  const query = context.toString();
  return query ? `?${query}` : "";
}

export function withQueryParam(contextQuery: string, key: string, value: string): string {
  const params = new URLSearchParams(contextQuery.startsWith("?") ? contextQuery.slice(1) : contextQuery);
  params.set(key, value);
  return `?${params.toString()}`;
}
