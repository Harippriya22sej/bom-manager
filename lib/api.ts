import { NextResponse } from "next/server";

export const ok = (data: unknown, init?: number) => NextResponse.json(data, { status: init ?? 200 });
export const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

export function parseIds(v: string | null): number[] {
  if (!v) return [];
  return v
    .split(",")
    .map((s) => parseInt(s, 10))
    .filter((n) => Number.isInteger(n) && n > 0);
}

export function flag(v: string | null | undefined, dflt: boolean): boolean {
  if (v === null || v === undefined || v === "") return dflt;
  return v === "1" || v === "true";
}

export function handle<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A): Promise<Response> => {
    try {
      return await fn(...a);
    } catch (e) {
      const msg = (e as Error).message || "Server error";
      console.error(e);
      return fail(/DATABASE_URL/.test(msg) ? "Database is not configured (DATABASE_URL missing)." : msg, 500);
    }
  };
}
