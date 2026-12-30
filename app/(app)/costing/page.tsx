"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, downloadXlsx, post, usePersisted, useBoms } from "@/lib/client";
import { pickBest, quote, type Offer, type Quote } from "@/lib/costing";
import { buildPriceItems, type PriceDetection } from "@/lib/parsePriceBom";
import {
  buildPayloadFromStaged,
  PriceBomImportModal,
  type StagedPriceBom,
} from "@/components/PriceBomImportModal";

interface OfferRow extends Offer {
  status: string; message: string | null; currency: string | null;
  distPn: string | null; url: string | null; fetchedAt: string;
}
interface Part {
  partKey: string; mpn: string; internalPn: string; description: string; unmatched: boolean;
  perBoardTotal: number; baseNeed: number; need: number;
  offers: { digikey?: OfferRow; mouser?: OfferRow };
}
interface Status { digikey: boolean; mouser: boolean }
interface PriceBom {
  id: number;
  name: string;
  sourceFile: string | null;
  currency: string;
  importedAt: string;
  itemCount: number;
  prices: Record<string, number>;
}

export default function CostingPage() {
  const { boms, error } = useBoms();
  const [builds, setBuilds] = usePersisted<Record<number, number>>("costing.builds", {});
  const [over, setOver] = usePersisted("costing.over", 0);
  const [dnp, setDnp] = usePersisted("costing.dnp", false);
  const [sup, setSup] = usePersisted("costing.supplied", false);
  const [cur, setCur] = usePersisted<"USD" | "INR">("costing.cur", "USD");
  const [rate, setRate] = usePersisted("costing.rate", 85);
  const [parts, setParts] = useState<Part[] | null>(null);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [err, setErr] = useState("");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [excluded, setExcluded] = useState<Record<string, boolean>>({});
  const [priceBoms, setPriceBoms] = useState<PriceBom[]>([]);
  const [stagedPriceBoms, setStagedPriceBoms] = useState<StagedPriceBom[] | null>(null);
  const [importNotice, setImportNotice] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PriceBom | null>(null);
  const priceFileInput = useRef<HTMLInputElement>(null);

  const loadPriceBoms = useCallback(async () => {
    try {
      const r = await api<{ priceBoms: PriceBom[] }>("/api/price-boms");
      setPriceBoms(r.priceBoms);
    } catch {
      /* ignore if DB not migrated yet */
    }
  }, []);

  useEffect(() => {
    void loadPriceBoms();
  }, [loadPriceBoms]);

  const items = (boms ?? []).map((b) => ({ bomId: b.id, buildQty: builds[b.id] ?? 0 })).filter((i) => i.buildQty > 0);

  async function calculate() {
    setErr("");
    setBusy("calc");
    try {
      const r = await post<{ parts: Part[] }>("/api/costing", { items, overagePct: over, includeDnp: dnp, includeSupplied: sup });
      setParts(r.parts);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function fetchPrices(force: boolean) {
    if (!parts) return;
    setErr("");
    setBusy("fetch");
    const keys = parts
      .filter((p) => !p.unmatched)
      .filter((p) => force || !p.offers.digikey || !p.offers.mouser)
      .map((p) => p.partKey);
    setProgress([0, keys.length]);
    try {
      for (let i = 0; i < keys.length; i += 5) {
        await post("/api/prices/refresh", { partKeys: keys.slice(i, i + 5), force });
        setProgress([Math.min(i + 5, keys.length), keys.length]);
      }
      await calculate();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
      setProgress(null);
    }
  }

  const [st, setSt] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/api/status").then(setSt).catch(() => {});
  }, []);

  async function submitPriceBoms(itemsToImport: StagedPriceBom[]) {
    const payload = buildPayloadFromStaged(itemsToImport);
    if (!payload.length) {
      setStagedPriceBoms(null);
      return;
    }
    setBusy("import");
    setErr("");
    setImportNotice("");
    try {
      const r = await post<{
        results: { name: string; count?: number; action?: string; skipped?: string }[];
      }>("/api/price-boms", { boms: payload });
      const okList = r.results.filter((x) => !x.skipped);
      const skipList = r.results.filter((x) => x.skipped);
      if (okList.length) {
        setImportNotice(
          `Imported ${okList.length} BOM pricing source(s): ` +
            okList.map((x) => `${x.name} (${x.count ?? 0} parts)`).join(", ") +
            (skipList.length ? `. Skipped: ${skipList.map((x) => `${x.name} (${x.skipped})`).join(", ")}` : "")
        );
      } else if (skipList.length) {
        setErr(`No BOMs imported: ${skipList.map((x) => `${x.name} (${x.skipped})`).join(", ")}`);
      }
      setStagedPriceBoms(null);
      await loadPriceBoms();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function handlePriceBomFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    setErr("");
    setImportNotice("");
    setBusy("parse");
    try {
      const staged: StagedPriceBom[] = [];
      const seenNames = new Set(priceBoms.map((b) => b.name.toLowerCase()));

      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        const fd = new FormData();
        fd.append("file", f);
        try {
          const res = await fetch("/api/price-boms/parse", { method: "POST", body: fd });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error || "Parse failed");
          const det = j.detection as PriceDetection;
          const dupInBatch = seenNames.has(String(j.suggestedName).toLowerCase());
          const exists = Boolean(j.exists || dupInBatch);
          seenNames.add(String(j.suggestedName).toLowerCase());
          staged.push({
            key: `${f.name}-${Date.now()}-${i}`,
            file: f,
            fileName: f.name,
            name: j.suggestedName,
            exists,
            existingName: j.existingName ?? (dupInBatch ? j.suggestedName : null),
            mode: exists ? "update" : "create",
            rows: j.rows,
            sheetNames: j.sheetNames,
            sheet: j.sheet,
            headerRow: det.headerRow,
            mapping: det.mapping,
          });
        } catch (e) {
          staged.push({
            key: `${f.name}-${Date.now()}-${i}`,
            file: f,
            fileName: f.name,
            name: f.name,
            exists: false,
            existingName: null,
            mode: "skip",
            rows: [],
            sheetNames: [],
            sheet: 0,
            headerRow: -1,
            mapping: { mpn: -1, price: -1 },
            error: (e as Error).message,
          });
        }
      }

      const needsReview = staged.some((s) => {
        if (s.error || s.exists) return true;
        if (s.headerRow < 0 || s.mapping.mpn < 0 || s.mapping.price < 0) return true;
        return buildPriceItems(s.rows, s.headerRow, s.mapping).items.length === 0;
      });

      if (needsReview) {
        setStagedPriceBoms(staged);
      } else {
        await submitPriceBoms(staged);
      }
    } finally {
      setBusy("");
    }
  }

  async function confirmRename(id: number) {
    const trimmed = renameText.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    setErr("");
    try {
      await api(`/api/price-boms/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      setRenamingId(null);
      await loadPriceBoms();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function confirmDelete(target: PriceBom) {
    setErr("");
    setBusy("delete");
    try {
      await api(`/api/price-boms/${target.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      setImportNotice(`Removed "${target.name}" pricing source.`);
      await loadPriceBoms();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const fx = cur === "INR" ? rate : 1;
  const money = (n: number | null | undefined, d = 3) =>
    n === null || n === undefined ? "–" : `${cur === "INR" ? "₹" : "$"}${(n * fx).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: d })}`;

  const calc = useMemo(() => {
    return (parts ?? []).map((p) => {
      const dk = p.offers.digikey?.status === "ok" ? p.offers.digikey : null;
      const mo = p.offers.mouser?.status === "ok" ? p.offers.mouser : null;
      const qd = quote(p.need, dk);
      const qm = quote(p.need, mo);

      const importedQuotes = priceBoms.map((pb) => {
        const unitPrice = p.unmatched ? undefined : pb.prices[p.partKey];
        if (unitPrice === undefined || unitPrice === null || !Number.isFinite(unitPrice)) {
          return { id: pb.id, name: pb.name, unitPrice: null as number | null, quote: null as Quote | null };
        }
        const q: Quote = {
          orderQty: p.need,
          unitPrice,
          total: unitPrice * p.need,
          inStock: true,
          bumped: false,
        };
        return { id: pb.id, name: pb.name, unitPrice, quote: q };
      });

      const best = pickBest([
        { src: "DigiKey", quote: qd },
        { src: "Mouser", quote: qm },
        ...importedQuotes.map((iq) => ({ src: iq.name, quote: iq.quote })),
      ]);
      return { p, dk, mo, qd, qm, importedQuotes, best };
    });
  }, [parts, priceBoms]);

  const shown = onlyProblems ? calc.filter((c) => !c.best || !c.best.quote!.inStock) : calc;
  const included = calc.filter((c) => !excluded[c.p.partKey]);
  const total = included.reduce((a, c) => a + (c.best?.quote?.total ?? 0), 0);
  const unpriced = included.filter((c) => !c.best).length;
  const lacking = included.filter((c) => c.best && !c.best.quote!.inStock).length;
  const shownIncluded = shown.filter((c) => !excluded[c.p.partKey]).length;
  const setShown = (on: boolean) =>
    setExcluded((ex) => {
      const n = { ...ex };
      for (const c of shown) n[c.p.partKey] = !on;
      return n;
    });

  const cell = (q: Quote | null, o: OfferRow | null, p: Part) =>
    !o ? <span className="muted">–</span> : (
      <div>
        <div className="num">{q ? money(q.unitPrice) : "–"} <span className="muted">× {q?.orderQty ?? ""}</span></div>
        <div className="muted num text-xs">stock {o.stock?.toLocaleString() ?? "?"}{q && !q.inStock ? " ⚠" : ""}</div>
      </div>
    );

  function exportXlsx() {
    const bomHeaders = priceBoms.flatMap((pb) => [`${pb.name} unit (USD)`, `${pb.name} total (USD)`]);
    void downloadXlsx(
      "bom-costing", "Costing",
      ["Part number", "Description", "Need", "DigiKey stock", "DigiKey order qty", "DigiKey unit (USD)", "DigiKey total (USD)",
       "Mouser stock", "Mouser order qty", "Mouser unit (USD)", "Mouser total (USD)",
       ...bomHeaders,
       "Best", "Best order qty", "Best total (USD)"],
      included.map(({ p, dk, mo, qd, qm, importedQuotes, best }) => [
        p.mpn || "(no part number)", p.description, p.need,
        dk?.stock ?? null, qd?.orderQty ?? null, qd?.unitPrice ?? null, qd?.total ?? null,
        mo?.stock ?? null, qm?.orderQty ?? null, qm?.unitPrice ?? null, qm?.total ?? null,
        ...importedQuotes.flatMap((iq) => [iq.unitPrice, iq.quote?.total ?? null]),
        best?.src ?? "", best?.quote?.orderQty ?? null, best?.quote?.total ?? null,
      ])
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Costing</h1>
      {error && <div className="badge badge-bad self-start">{error}</div>}
      {st && !st.digikey && !st.mouser && (
        <div className="card p-3 badge-warn">No DigiKey or Mouser API credentials are configured on the server yet. See Settings.</div>
      )}
      <div className="card p-4 flex flex-col gap-4 max-w-5xl">
        <div>
          <div className="font-medium mb-2">How many of each board will you build?</div>
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
            {boms?.map((b) => (
              <label key={b.id} className="flex items-center justify-between gap-2">
                <span className="truncate" title={b.name}>{b.name}</span>
                <input
                  className="input w-24 text-right" type="number" min={0} value={builds[b.id] ?? 0}
                  onChange={(e) => setBuilds({ ...builds, [b.id]: Math.max(0, parseInt(e.target.value || "0", 10)) })}
                />
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">Overage / scrap %
            <input className="input w-20" type="number" min={0} value={over} onChange={(e) => setOver(Math.max(0, Number(e.target.value)))} />
          </label>
          <label className="flex items-center gap-1 muted"><input type="checkbox" checked={dnp} onChange={(e) => setDnp(e.target.checked)} /> Include DNP</label>
          <label className="flex items-center gap-1 muted"><input type="checkbox" checked={sup} onChange={(e) => setSup(e.target.checked)} /> Include consigned / customer-supplied</label>
          <label className="flex items-center gap-2">Currency
            <select className="input" value={cur} onChange={(e) => setCur(e.target.value as "USD" | "INR")}>
              <option>USD</option><option>INR</option>
            </select>
          </label>
          {cur === "INR" && (
            <label className="flex items-center gap-2">₹ per $
              <input className="input w-20" type="number" min={1} step="0.1" value={rate} onChange={(e) => setRate(Number(e.target.value))} />
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button className="btn btn-primary" disabled={!items.length || !!busy} onClick={calculate}>
            {busy === "calc" ? "Working…" : "Calculate parts needed"}
          </button>
          <button className="btn" disabled={!parts || !!busy} onClick={() => fetchPrices(false)}>Fetch missing prices</button>
          <button className="btn" disabled={!parts || !!busy} onClick={() => fetchPrices(true)}>Refresh all prices</button>
          <button className="btn" disabled={!!busy} onClick={() => priceFileInput.current?.click()}>
            {busy === "parse" || busy === "import" ? "Importing BOM…" : "Import BOM with Prices"}
          </button>
          <input
            ref={priceFileInput}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv"
            hidden
            onChange={(e) => {
              if (e.target.files?.length) void handlePriceBomFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {progress && (
            <span className="muted">Looking up {progress[0]} / {progress[1]}…
              <progress className="ml-2" value={progress[0]} max={Math.max(1, progress[1])} />
            </span>
          )}
        </div>
        <div className="muted text-xs">
          Prices are USD list prices from DigiKey / Mouser, cached for 24 h. “× N” is the quantity you would actually order after MOQ, pack multiples, and buying up to a cheaper price break.
        </div>
      </div>
      {err && <div className="badge badge-bad self-start">{err}</div>}
      {importNotice && <div className="badge badge-good self-start">{importNotice}</div>}

      {parts && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-base">Best-price total: {money(total, 2)}</span>
            {unpriced > 0 && <span className="badge badge-warn">{unpriced} part(s) without a price</span>}
            {lacking > 0 && <span className="badge badge-bad">{lacking} part(s) short on stock</span>}
            <span className="muted">{included.length} of {calc.length} parts selected</span>
            <label className="flex items-center gap-1 muted"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only problems</label>
            <button className="btn" onClick={exportXlsx}>Export Excel</button>
          </div>
          <div className="card overflow-auto" style={{ maxHeight: "70vh" }}>
            <table className="dt">
              <thead>
                <tr>
                  <th className="sticky-l">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox" aria-label="Select all shown parts"
                        checked={shown.length > 0 && shownIncluded === shown.length}
                        ref={(el) => { if (el) el.indeterminate = shownIncluded > 0 && shownIncluded < shown.length; }}
                        onChange={(e) => setShown(e.target.checked)}
                      />
                      Part number
                    </label>
                  </th><th>Description</th><th className="num">Need</th>
                  <th>DigiKey</th><th>Mouser</th>
                  {priceBoms.map((pb) => (
                    <th key={pb.id} style={{ minWidth: 140 }}>
                      {renamingId === pb.id ? (
                        <form
                          className="flex items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void confirmRename(pb.id);
                          }}
                        >
                          <input
                            className="input py-0.5 px-1.5 text-xs w-28"
                            value={renameText}
                            autoFocus
                            onChange={(e) => setRenameText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") setRenamingId(null);
                            }}
                          />
                          <button type="submit" className="btn py-0.5 px-1.5 text-xs" title="Save name">✓</button>
                        </form>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate" title={pb.name}>{pb.name}</span>
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className="muted hover:text-inherit text-xs px-1 cursor-pointer"
                              title={`Rename ${pb.name}`}
                              aria-label={`Rename ${pb.name}`}
                              onClick={() => {
                                setRenamingId(pb.id);
                                setRenameText(pb.name);
                              }}
                            >
                              ✎
                            </button>
                            <button
                              type="button"
                              className="muted hover:text-inherit text-xs px-1 cursor-pointer"
                              title={`Remove ${pb.name}`}
                              aria-label={`Remove ${pb.name}`}
                              onClick={() => setDeleteTarget(pb)}
                            >
                              ×
                            </button>
                          </span>
                        </div>
                      )}
                    </th>
                  ))}
                  <th>Best</th><th className="num">Line total</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ p, dk, mo, qd, qm, importedQuotes, best }) => (
                  <tr key={p.partKey} style={{ opacity: excluded[p.partKey] ? 0.45 : 1 }}>
                    <td className="sticky-l mono">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox" aria-label={`Include ${p.mpn || p.description}`}
                          checked={!excluded[p.partKey]}
                          onChange={(e) => setExcluded({ ...excluded, [p.partKey]: !e.target.checked })}
                        />
                        {p.unmatched ? <span className="badge badge-warn">no part number</span> : p.mpn}
                      </label>
                    </td>
                    <td style={{ minWidth: 240 }}>{p.description}</td>
                    <td className="num">{p.need.toLocaleString()}</td>
                    <td>{cell(qd, dk, p)}{p.offers.digikey && p.offers.digikey.status !== "ok" && <span className="muted text-xs">{p.offers.digikey.status === "not_found" ? "not found" : p.offers.digikey.status}</span>}</td>
                    <td>{cell(qm, mo, p)}{p.offers.mouser && p.offers.mouser.status !== "ok" && <span className="muted text-xs">{p.offers.mouser.status === "not_found" ? "not found" : p.offers.mouser.status}</span>}</td>
                    {importedQuotes.map((iq) => (
                      <td key={iq.id} className="num">
                        {iq.quote ? (
                          <div>
                            <div className="num">{money(iq.quote.unitPrice)} <span className="muted">× {iq.quote.orderQty}</span></div>
                            <div className="muted num text-xs">{money(iq.quote.total, 2)}</div>
                          </div>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    ))}
                    <td>
                      {best ? (
                        <>
                          {best.src} {!best.quote!.inStock && <span className="badge badge-bad">low stock</span>}
                          {best.quote!.bumped && <div className="muted text-xs">buy {best.quote!.orderQty}</div>}
                        </>
                      ) : <span className="muted">–</span>}
                    </td>
                    <td className="num">{best ? money(best.quote!.total, 2) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {stagedPriceBoms && (
        <PriceBomImportModal
          staged={stagedPriceBoms}
          busy={busy === "import"}
          onChange={setStagedPriceBoms}
          onConfirm={() => void submitPriceBoms(stagedPriceBoms)}
          onClose={() => setStagedPriceBoms(null)}
        />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(18, 22, 30, 0.45)" }}
          role="dialog"
          aria-modal="true"
          aria-label="Remove BOM pricing source"
        >
          <div className="card p-5 w-full max-w-md flex flex-col gap-4">
            <h2 className="text-base font-semibold">Remove BOM Pricing Source</h2>
            <p>Are you sure you want to remove this BOM pricing source?</p>
            <div className="muted text-xs">
              Pricing source: <strong>{deleteTarget.name}</strong>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button className="btn" disabled={busy === "delete"} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="btn btn-danger" disabled={busy === "delete"} onClick={() => void confirmDelete(deleteTarget)}>
                {busy === "delete" ? "Removing…" : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
