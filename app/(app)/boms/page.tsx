"use client";
import { useRef, useState } from "react";
import { api, post, useBoms } from "@/lib/client";
import {
  FIELD_LABELS, buildLines, detect, type Detection, type Field, type Mapping,
} from "@/lib/parseBom";

interface Staged {
  key: string;
  fileName: string;
  name: string;
  revision: string;
  exists: boolean;
  replace: boolean;
  rows: string[][];
  sheetNames: string[];
  sheet: number;
  file: File;
  headerRow: number;
  mapping: Mapping;
  include: boolean;
  error?: string;
}

const FIELDS = Object.keys(FIELD_LABELS) as Field[];

export default function BomsPage() {
  const { boms, error, reload } = useBoms();
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function parseFiles(files: FileList | File[]) {
    setMsg("");
    const out: Staged[] = [];
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", f);
      try {
        const res = await fetch("/api/boms/parse", { method: "POST", body: fd });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || "Parse failed");
        const det = j.detection as Detection;
        out.push({
          key: `${f.name}-${Date.now()}-${out.length}`, fileName: f.name, name: j.suggestedName,
          revision: "", exists: j.exists, replace: j.exists, rows: j.rows, sheetNames: j.sheetNames,
          sheet: j.sheet, file: f, headerRow: det.headerRow, mapping: det.mapping, include: true,
        });
      } catch (e) {
        out.push({
          key: `${f.name}-${Date.now()}-${out.length}`, fileName: f.name, name: f.name, revision: "",
          exists: false, replace: false, rows: [], sheetNames: [], sheet: 0, file: f, headerRow: -1,
          mapping: detect([]).mapping, include: false, error: (e as Error).message,
        });
      }
    }
    setStaged((s) => [...s, ...out]);
  }

  const update = (key: string, patch: Partial<Staged>) =>
    setStaged((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function changeSheet(st: Staged, sheet: number) {
    const fd = new FormData();
    fd.append("file", st.file);
    fd.append("sheet", String(sheet));
    const res = await fetch("/api/boms/parse", { method: "POST", body: fd });
    const j = await res.json();
    if (!res.ok) return setMsg(j.error || "Parse failed");
    const det = j.detection as Detection;
    update(st.key, { rows: j.rows, sheet: j.sheet, headerRow: det.headerRow, mapping: det.mapping });
  }

  async function doImport() {
    const ready = staged.filter((s) => s.include && !s.error);
    const payload = ready.map((s) => ({
      name: s.name, revision: s.revision, sourceFile: s.fileName, replace: s.replace,
      lines: buildLines(s.rows, s.headerRow, s.mapping).lines,
    }));
    setBusy(true);
    setMsg("");
    try {
      const r = await post<{ results: { name: string; lines?: number; skipped?: string }[] }>(
        "/api/boms/import", { boms: payload }
      );
      const okN = r.results.filter((x) => !x.skipped);
      const skipped = r.results.filter((x) => x.skipped);
      setMsg(
        `Imported ${okN.length} BOM(s), ${okN.reduce((a, b) => a + (b.lines ?? 0), 0)} lines.` +
          (skipped.length ? ` Skipped: ${skipped.map((s) => `${s.name} (${s.skipped})`).join(", ")}.` : "")
      );
      setStaged([]);
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function rename(id: number, current: string) {
    const name = prompt("New name", current);
    if (!name || name === current) return;
    try {
      await api(`/api/boms/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  async function remove(id: number, name: string) {
    if (!confirm(`Delete BOM "${name}"? This cannot be undone.`)) return;
    await api(`/api/boms/${id}`, { method: "DELETE" });
    await reload();
  }

  return (
    <div className="page-stack max-w-6xl">
      <div
        className="card dropzone p-8 text-center cursor-pointer"
        style={{ borderStyle: "dashed", borderColor: drag ? "var(--accent)" : undefined }}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void parseFiles(e.dataTransfer.files); }}
      >
        <div className="font-medium">Drop BOM files here, or click to choose</div>
        <div className="muted mt-1">Excel (.xlsx) or CSV. Select as many files as you like.</div>
        <input
          ref={input} type="file" multiple accept=".xlsx,.csv" hidden
          onChange={(e) => { if (e.target.files) void parseFiles(e.target.files); e.target.value = ""; }}
        />
      </div>

      {msg && <div className="card p-3">{msg}</div>}

      {staged.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-semibold text-base">Check before importing</h2>
            <button className="btn btn-primary" disabled={busy || !staged.some((s) => s.include && !s.error)} onClick={doImport}>
              {busy ? "Importing…" : `Import ${staged.filter((s) => s.include && !s.error).length} file(s)`}
            </button>
            <button className="btn" onClick={() => setStaged([])}>Cancel</button>
          </div>
          {staged.map((s) => {
            const built = s.error ? { lines: [], skipped: 0 } : buildLines(s.rows, s.headerRow, s.mapping);
            const noMpn = built.lines.filter((l) => l.unmatched).length;
            const headers = s.headerRow >= 0 ? s.rows[s.headerRow] ?? [] : [];
            return (
              <div key={s.key} className="card p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input type="checkbox" checked={s.include} disabled={!!s.error} onChange={(e) => update(s.key, { include: e.target.checked })} />
                  <span className="muted">{s.fileName}</span>
                  <input className="input" value={s.name} onChange={(e) => update(s.key, { name: e.target.value })} aria-label="BOM name" />
                  <input className="input w-24" placeholder="Revision" value={s.revision} onChange={(e) => update(s.key, { revision: e.target.value })} />
                  {s.sheetNames.length > 1 && (
                    <label className="flex items-center gap-1">
                      <span className="muted">Sheet</span>
                      <select className="input" value={s.sheet} onChange={(e) => void changeSheet(s, Number(e.target.value))}>
                        {s.sheetNames.map((n, i) => <option key={i} value={i}>{n}</option>)}
                      </select>
                    </label>
                  )}
                  {s.exists && (
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={s.replace} onChange={(e) => update(s.key, { replace: e.target.checked })} />
                      <span className="badge badge-warn">Name exists – replace it</span>
                    </label>
                  )}
                </div>
                {s.error ? (
                  <div className="badge badge-bad self-start">{s.error}</div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-3">
                      {FIELDS.map((f) => (
                        <label key={f} className="flex flex-col gap-1">
                          <span className="muted text-xs">{FIELD_LABELS[f]}</span>
                          <select
                            className="input"
                            value={s.mapping[f]}
                            onChange={(e) => update(s.key, { mapping: { ...s.mapping, [f]: Number(e.target.value) } })}
                          >
                            <option value={-1}>— not used —</option>
                            {headers.map((h, i) => (h ? <option key={i} value={i}>{h}</option> : null))}
                          </select>
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`badge ${built.lines.length ? "badge-good" : "badge-bad"}`}>{built.lines.length} lines found</span>
                      {noMpn > 0 && <span className="badge badge-warn">{noMpn} without part number</span>}
                      {s.mapping.qty < 0 && <span className="badge badge-bad">Choose the Quantity column</span>}
                    </div>
                    <div className="overflow-auto max-h-48 card">
                      <table className="dt">
                        <thead><tr><th>Part number</th><th>Description</th><th>Designators</th><th className="num">Qty</th><th>Note</th></tr></thead>
                        <tbody>
                          {built.lines.slice(0, 5).map((l, i) => (
                            <tr key={i}>
                              <td className="mono">{l.mpn || <span className="muted">(none)</span>}</td>
                              <td>{l.description}</td><td>{l.designators}</td>
                              <td className="num">{l.qty}</td><td>{l.note}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section>
        <div className="section-heading">
          <div>
            <h2>Your BOMs</h2>
            <p className="muted mt-1">Imported assemblies and their line-item summaries.</p>
          </div>
        </div>
        {error && <div className="badge badge-bad mb-2">{error}</div>}
        <div className="card overflow-auto">
          <table className="dt">
            <thead><tr><th>Name</th><th>Revision</th><th className="num">Lines</th><th className="num">Parts per board</th><th>Without part no.</th><th>Imported</th><th></th></tr></thead>
            <tbody>
              {boms === null && <tr><td colSpan={7} className="muted">Loading…</td></tr>}
              {boms?.length === 0 && <tr><td colSpan={7} className="muted">No BOMs yet. Drop some files above.</td></tr>}
              {boms?.map((b) => (
                <tr key={b.id}>
                  <td className="font-medium">{b.name}</td>
                  <td>{b.revision ?? ""}</td>
                  <td className="num">{b.lines}</td>
                  <td className="num">{b.total_qty}</td>
                  <td>{b.unmatched ? <span className="badge badge-warn">{b.unmatched}</span> : ""}</td>
                  <td className="muted">{new Date(b.imported_at).toLocaleDateString()}</td>
                  <td className="whitespace-nowrap">
                    <button className="btn" onClick={() => rename(b.id, b.name)}>Rename</button>{" "}
                    <button className="btn btn-danger" onClick={() => remove(b.id, b.name)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
