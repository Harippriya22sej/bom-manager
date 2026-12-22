"use client";
import { useCallback, useEffect, useState } from "react";

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (res.status === 401) {
    window.location.href = "/login";
    throw new Error("Not signed in");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

export const post = <T,>(url: string, body: unknown) =>
  api<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export interface BomRow {
  id: number;
  name: string;
  revision: string | null;
  source_file: string | null;
  build_qty: number;
  imported_at: string;
  lines: number;
  total_qty: number;
  unmatched: number;
}

export function useBoms() {
  const [boms, setBoms] = useState<BomRow[] | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      setBoms((await api<{ boms: BomRow[] }>("/api/boms")).boms);
      setError("");
    } catch (e) {
      setError((e as Error).message);
      setBoms([]);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { boms, error, reload };
}

/** localStorage-backed state that never throws (private windows etc). */
export function usePersisted<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const s = localStorage.getItem(key);
      if (s !== null) setV(JSON.parse(s) as T);
    } catch {
      /* ignore */
    }
    setReady(true);
  }, [key]);
  const set = useCallback(
    (n: T | ((p: T) => T)) => {
      setV((prev) => {
        const next = typeof n === "function" ? (n as (p: T) => T)(prev) : n;
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key]
  );
  return [v, set, ready] as const;
}

export async function downloadXlsx(
  fileName: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | null)[][]
) {
  const res = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sheetName, headers, rows }),
  });
  if (!res.ok) throw new Error("Export failed");
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName.replace(/[^\w.\- ]+/g, "_") + ".xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
