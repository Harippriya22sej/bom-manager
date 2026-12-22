"use client";
import { useEffect, useMemo, useState } from "react";
import BomPicker from "@/components/BomPicker";
import { api, downloadXlsx, usePersisted, useBoms } from "@/lib/client";

interface Report {
  boms: { id: number; name: string }[];
  parts: {
    partKey: string; mpn: string; internalPn: string; description: string; unmatched: boolean;
    perBom: Record<number, number>; total: number;
  }[];
}
type SortKey = "part" | "desc" | "total";

export default function ReportPage() {
  const { boms, error } = useBoms();
  const [sel, setSel, ready] = usePersisted<number[] | null>("sel.report", null);
  const [dnp, setDnp] = usePersisted("opt.dnp", false);
  const [sup, setSup] = usePersisted("opt.supplied", true);
  const [rep, setRep] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "part", dir: 1 });

  useEffect(() => {
    if (boms && ready && sel === null) setSel(boms.map((b) => b.id));
  }, [boms, ready, sel, setSel]);
  const selected = (sel ?? []).filter((id) => boms?.some((b) => b.id === id));

  async function generate() {
    setBusy(true);
    setErr("");
    try {
      setRep(await api<Report>(`/api/report?bomIds=${selected.join(",")}&includeDnp=${dnp ? 1 : 0}&includeSupplied=${sup ? 1 : 0}`));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const rows = useMemo(() => {
    if (!rep) return [];
    const f = filter.trim().toLowerCase();
    const list = rep.parts.filter(
      (p) => !f || `${p.partKey} ${p.mpn} ${p.internalPn} ${p.description}`.toLowerCase().includes(f)
    );
    list.sort((a, b) => {
      const c =
        sort.k === "total" ? a.total - b.total
        : sort.k === "desc" ? a.description.localeCompare(b.description)
        : (a.mpn || a.partKey).localeCompare(b.mpn || b.partKey);
      return c * sort.dir;
    });
    return list;
  }, [rep, filter, sort]);

  const th = (k: SortKey, label: string, cls = "") => (
    <th className={`sortable ${cls}`} onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : 1 }))}>
      {label} {sort.k === k ? (sort.dir === 1 ? "▲" : "▼") : ""}
    </th>
  );

  function exportXlsx() {
    if (!rep) return;
    void downloadXlsx(
      "full-bom-report", "Full report",
      ["Part number", "Internal PN", "Description", ...rep.boms.map((b) => b.name), "Total"],
      rows.map((p) => [p.mpn || "(no part number)", p.internalPn, p.description, ...rep.boms.map((b) => p.perBom[b.id] ?? 0), p.total])
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Full report</h1>
      {error && <div className="badge badge-bad self-start">{error}</div>}
      <div className="card p-4 flex flex-col gap-4 max-w-5xl">
        {boms && <BomPicker boms={boms} selected={selected} onChange={setSel} />}
        <div className="flex flex-wrap gap-4 items-center">
          <label className="flex items-center gap-1 muted"><input type="checkbox" checked={dnp} onChange={(e) => setDnp(e.target.checked)} /> Include DNP lines</label>
          <label className="flex items-center gap-1 muted"><input type="checkbox" checked={sup} onChange={(e) => setSup(e.target.checked)} /> Include consigned / customer-supplied</label>
          <button className="btn btn-primary" onClick={generate} disabled={busy || !selected.length}>
            {busy ? "Working…" : "Generate full report"}
          </button>
        </div>
      </div>
      {err && <div className="badge badge-bad self-start">{err}</div>}
      {rep && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input className="input w-72" placeholder="Filter parts…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <span className="muted">{rows.length} part(s) across {rep.boms.length} BOM(s)</span>
            <button className="btn" onClick={exportXlsx}>Export Excel</button>
          </div>
          <div className="card overflow-auto" style={{ maxHeight: "70vh" }}>
            <table className="dt">
              <thead>
                <tr>
                  {th("part", "Part number", "sticky-l")}
                  {th("desc", "Description")}
                  {rep.boms.map((b) => <th key={b.id} className="num" title={b.name}>{b.name}</th>)}
                  {th("total", "Total", "num")}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.partKey}>
                    <td className="sticky-l mono">
                      {p.mpn || <span className="badge badge-warn">no part number</span>}
                    </td>
                    <td style={{ minWidth: 260 }}>{p.description}</td>
                    {rep.boms.map((b) => {
                      const q = p.perBom[b.id];
                      return <td key={b.id} className="num" style={{ color: q ? undefined : "var(--muted)" }}>{q ?? "–"}</td>;
                    })}
                    <td className="num font-semibold">{p.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
