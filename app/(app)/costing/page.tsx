"use client";
import { useEffect, useMemo, useState } from "react";
import { api, downloadXlsx, post, usePersisted, useBoms } from "@/lib/client";
import { pickBest, quote, type Offer, type Quote } from "@/lib/costing";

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

  const fx = cur === "INR" ? rate : 1;
  const money = (n: number | null | undefined, d = 3) =>
    n === null || n === undefined ? "–" : `${cur === "INR" ? "₹" : "$"}${(n * fx).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: d })}`;

  const calc = useMemo(() => {
    return (parts ?? []).map((p) => {
      const dk = p.offers.digikey?.status === "ok" ? p.offers.digikey : null;
      const mo = p.offers.mouser?.status === "ok" ? p.offers.mouser : null;
      const qd = quote(p.need, dk);
      const qm = quote(p.need, mo);
      const best = pickBest([
        { src: "DigiKey" as const, quote: qd },
        { src: "Mouser" as const, quote: qm },
      ]);
      return { p, dk, mo, qd, qm, best };
    });
  }, [parts]);

  const shown = onlyProblems ? calc.filter((c) => !c.best || !c.best.quote!.inStock) : calc;
  const total = calc.reduce((a, c) => a + (c.best?.quote?.total ?? 0), 0);
  const unpriced = calc.filter((c) => !c.best).length;
  const lacking = calc.filter((c) => c.best && !c.best.quote!.inStock).length;

  const cell = (q: Quote | null, o: OfferRow | null, p: Part) =>
    !o ? <span className="muted">–</span> : (
      <div>
        <div className="num">{q ? money(q.unitPrice) : "–"} <span className="muted">× {q?.orderQty ?? ""}</span></div>
        <div className="muted num text-xs">stock {o.stock?.toLocaleString() ?? "?"}{q && !q.inStock ? " ⚠" : ""}</div>
      </div>
    );

  function exportXlsx() {
    void downloadXlsx(
      "bom-costing", "Costing",
      ["Part number", "Description", "Need", "DigiKey stock", "DigiKey order qty", "DigiKey unit (USD)", "DigiKey total (USD)",
       "Mouser stock", "Mouser order qty", "Mouser unit (USD)", "Mouser total (USD)", "Best", "Best order qty", "Best total (USD)"],
      calc.map(({ p, dk, mo, qd, qm, best }) => [
        p.mpn || "(no part number)", p.description, p.need,
        dk?.stock ?? null, qd?.orderQty ?? null, qd?.unitPrice ?? null, qd?.total ?? null,
        mo?.stock ?? null, qm?.orderQty ?? null, qm?.unitPrice ?? null, qm?.total ?? null,
        best?.src ?? "", best?.quote?.orderQty ?? null, best?.quote?.total ?? null,
      ])
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Costing</h1>
      {error && <div className="badge badge-bad self-start">{error}</div>}
      {st && !st.digikey && !st.mouser && (
        <div className="card p-3 badge-warn">No DigiKey or Mouser API keys are configured on the server yet. See Settings.</div>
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

      {parts && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-base">Best-price total: {money(total, 2)}</span>
            {unpriced > 0 && <span className="badge badge-warn">{unpriced} part(s) without a price</span>}
            {lacking > 0 && <span className="badge badge-bad">{lacking} part(s) short on stock</span>}
            <label className="flex items-center gap-1 muted"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only problems</label>
            <button className="btn" onClick={exportXlsx}>Export Excel</button>
          </div>
          <div className="card overflow-auto" style={{ maxHeight: "70vh" }}>
            <table className="dt">
              <thead>
                <tr>
                  <th className="sticky-l">Part number</th><th>Description</th><th className="num">Need</th>
                  <th>DigiKey</th><th>Mouser</th><th>Best</th><th className="num">Line total</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ p, dk, mo, qd, qm, best }) => (
                  <tr key={p.partKey}>
                    <td className="sticky-l mono">
                      {p.unmatched ? <span className="badge badge-warn">no part number</span> : p.mpn}
                    </td>
                    <td style={{ minWidth: 240 }}>{p.description}</td>
                    <td className="num">{p.need.toLocaleString()}</td>
                    <td>{cell(qd, dk, p)}{p.offers.digikey && p.offers.digikey.status !== "ok" && <span className="muted text-xs">{p.offers.digikey.status === "not_found" ? "not found" : p.offers.digikey.status}</span>}</td>
                    <td>{cell(qm, mo, p)}{p.offers.mouser && p.offers.mouser.status !== "ok" && <span className="muted text-xs">{p.offers.mouser.status === "not_found" ? "not found" : p.offers.mouser.status}</span>}</td>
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
    </div>
  );
}
