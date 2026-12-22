import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";

// Returns the parts you need to buy (qty per board x boards to build, plus overage)
// together with whatever distributor data is already cached.
export const POST = handle(async (req: Request) => {
  const b = (await req.json().catch(() => null)) as {
    items?: { bomId: number; buildQty: number }[];
    overagePct?: number;
    includeDnp?: boolean;
    includeSupplied?: boolean;
  } | null;
  const items = (b?.items ?? []).filter((i) => Number.isInteger(i.bomId) && i.buildQty > 0);
  if (!items.length) return fail("Pick at least one BOM with a build quantity above 0");
  const over = Math.max(0, Number(b?.overagePct ?? 0)) / 100;
  const ids = items.map((i) => i.bomId);
  const builds = items.map((i) => Math.round(i.buildQty));
  const rows = await query<{
    part_key: string; mpn: string | null; internal_pn: string | null; description: string | null;
    per_board_total: number; need: string; unmatched: boolean;
  }>(
    `WITH want AS (SELECT * FROM unnest($1::int[], $2::int[]) AS t(bom_id, build_qty))
     SELECT l.part_key, MAX(l.mpn) AS mpn, MAX(l.internal_pn) AS internal_pn, MAX(l.description) AS description,
            SUM(l.qty)::int AS per_board_total,
            SUM(l.qty::bigint * w.build_qty)::text AS need,
            BOOL_OR(l.unmatched) AS unmatched
       FROM bom_lines l JOIN want w ON w.bom_id = l.bom_id
      WHERE ($3 OR NOT l.dnp) AND ($4 OR NOT l.supplied)
      GROUP BY l.part_key ORDER BY l.part_key`,
    [ids, builds, b?.includeDnp ?? false, b?.includeSupplied ?? false]
  );
  const keys = rows.map((r) => r.part_key);
  const cache = keys.length
    ? await query<{
        source: string; part_key: string; status: string; message: string | null; stock: number | null;
        moq: number | null; multiple: number | null; currency: string | null;
        price_breaks: { qty: number; price: number }[] | null; dist_pn: string | null; url: string | null;
        fetched_at: string;
      }>(`SELECT * FROM part_cache WHERE part_key = ANY($1)`, [keys])
    : [];
  const byKey = new Map<string, Record<string, unknown>>();
  for (const c of cache) {
    const e = byKey.get(c.part_key) ?? {};
    e[c.source] = {
      status: c.status, message: c.message, stock: c.stock, moq: c.moq, multiple: c.multiple,
      currency: c.currency, priceBreaks: c.price_breaks ?? [], distPn: c.dist_pn, url: c.url,
      fetchedAt: c.fetched_at,
    };
    byKey.set(c.part_key, e);
  }
  const parts = rows.map((r) => {
    const base = Number(r.need);
    return {
      partKey: r.part_key, mpn: r.mpn ?? "", internalPn: r.internal_pn ?? "",
      description: r.description ?? "", unmatched: r.unmatched,
      perBoardTotal: r.per_board_total, baseNeed: base,
      need: Math.ceil(base * (1 + over)),
      offers: byKey.get(r.part_key) ?? {},
    };
  });
  return ok({ parts });
});
