"use client";
import { useEffect, useState } from "react";
import BomPicker from "@/components/BomPicker";
import { api, downloadXlsx, usePersisted, useBoms } from "@/lib/client";

interface Result {
  boms: { id: number; name: string }[];
  parts: {
    partKey: string; mpn: string; internalPn: string; description: string;
    perBom: Record<number, { qty: number; designators: string }>; total: number;
  }[];
  exactKey: string;
}

export default function SearchPage() {
  const { boms, error } = useBoms();
  const [sel, setSel, ready] = usePersisted<number[] | null>("sel.search", null);
  const [q, setQ] = useState("");
  const [dnp, setDnp] = usePersisted("opt.dnp", false);
  const [sup, setSup] = usePersisted("opt.supplied", true);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (boms && ready && sel === null) setSel(boms.map((b) => b.id)); // default: all
  }, [boms, ready, sel, setSel]);
  const selected = (sel ?? []).filter((id) => boms?.some((b) => b.id === id));

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    setBusy(true);
    try {
      setRes(await api<Result>(`/api/search?q=${encodeURIComponent(q)}&bomIds=${selected.join(",")}&includeDnp=${dnp ? 1 : 0}&includeSupplied=${sup ? 1 : 0}`));
    } catch (x) {
      setErr((x as Error).message);
      setRes(null);
    } finally {
      setBusy(false);
    }
  }

  function exportXlsx() {
    if (!res) return;
    const rows: (string | number | null)[][] = [];
    for (const p of res.parts)
      for (const b of res.boms) {
        const e = p.perBom[b.id];
        rows.push([p.mpn || p.partKey, p.description, b.name, e?.qty ?? 0, e?.designators ?? ""]);
      }
    void downloadXlsx(`part-search-${q}`, "Part search", ["Part number", "Description", "BOM", "Qty per board", "Designators"], rows);
  }

  return (
    <div className="flex flex-col gap-4 max-w-5xl">
      <h1 className="text-xl font-semibold">Part search</h1>
      {error && <div className="badge badge-bad self-start">{error}</div>}
      <form onSubmit={run} className="card p-4 flex flex-col gap-4">
        <div className="flex gap-2">
          <input
            className="input flex-1" placeholder="Part number (or part of one), e.g. CC0603KRX7R9BB104"
            value={q} onChange={(e) => setQ(e.target.value)} autoFocus
          />
          <button className="btn btn-primary" disabled={busy || q.trim().length < 2 || !selected.length}>Search</button>
        </div>
        {boms && <BomPicker boms={boms} selected={selected} onChange={setSel} />}
        <div className="flex gap-4 muted">
          <label className="flex items-center gap-1"><input type="checkbox" checked={dnp} onChange={(e) => setDnp(e.target.checked)} /> Include DNP lines</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={sup} onChange={(e) => setSup(e.target.checked)} /> Include consigned / customer-supplied</label>
        </div>
      </form>
      {err && <div className="badge badge-bad self-start">{err}</div>}
      {res && res.parts.length === 0 && <div className="card p-4">No part matching “{q}” in the selected BOMs.</div>}
      {res && res.parts.length > 0 && (
        <>
          <div className="flex items-center gap-3">
            <span className="muted">{res.parts.length} matching part(s)</span>
            <button className="btn" onClick={exportXlsx}>Export Excel</button>
          </div>
          {res.parts.map((p) => (
            <div key={p.partKey} className="card overflow-auto">
              <div className="p-3 border-b" style={{ borderColor: "var(--line)" }}>
                <div className="mono font-semibold">{p.mpn || p.partKey}</div>
                <div className="muted">{p.description}{p.internalPn ? ` · ${p.internalPn}` : ""}</div>
              </div>
              <table className="dt">
                <thead><tr><th>BOM</th><th className="num">Qty per board</th><th>Designators</th></tr></thead>
                <tbody>
                  {res.boms.map((b) => {
                    const e = p.perBom[b.id];
                    return (
                      <tr key={b.id} style={{ opacity: e ? 1 : 0.5 }}>
                        <td>{b.name}</td>
                        <td className="num">{e ? e.qty : "–"}</td>
                        <td className="muted">{e?.designators}</td>
                      </tr>
                    );
                  })}
                  <tr><td className="font-semibold">Total</td><td className="num font-semibold">{p.total}</td><td></td></tr>
                </tbody>
              </table>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
