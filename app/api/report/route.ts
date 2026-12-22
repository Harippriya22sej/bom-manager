import { flag, handle, ok, parseIds } from "@/lib/api";
import { query } from "@/lib/db";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const bomIds = parseIds(sp.get("bomIds"));
  const includeDnp = flag(sp.get("includeDnp"), false);
  const includeSupplied = flag(sp.get("includeSupplied"), true);
  const boms = await query<{ id: number; name: string }>(
    bomIds.length
      ? `SELECT id, name FROM boms WHERE id = ANY($1) ORDER BY lower(name)`
      : `SELECT id, name FROM boms ORDER BY lower(name)`,
    bomIds.length ? [bomIds] : []
  );
  const ids = boms.map((b) => b.id);
  const rows = await query<{
    part_key: string; bom_id: number; qty: number; mpn: string | null;
    internal_pn: string | null; description: string | null; unmatched: boolean;
  }>(
    `SELECT part_key, bom_id, SUM(qty)::int AS qty, MAX(mpn) AS mpn, MAX(internal_pn) AS internal_pn,
            MAX(description) AS description, BOOL_OR(unmatched) AS unmatched
       FROM bom_lines
      WHERE bom_id = ANY($1) AND ($2 OR NOT dnp) AND ($3 OR NOT supplied)
      GROUP BY part_key, bom_id`,
    [ids, includeDnp, includeSupplied]
  );
  const map = new Map<string, {
    partKey: string; mpn: string; internalPn: string; description: string;
    unmatched: boolean; perBom: Record<number, number>; total: number;
  }>();
  for (const r of rows) {
    let p = map.get(r.part_key);
    if (!p) {
      p = {
        partKey: r.part_key, mpn: r.mpn ?? "", internalPn: r.internal_pn ?? "",
        description: r.description ?? "", unmatched: r.unmatched, perBom: {}, total: 0,
      };
      map.set(r.part_key, p);
    }
    p.perBom[r.bom_id] = r.qty;
    p.total += r.qty;
  }
  const parts = [...map.values()].sort((a, b) => a.partKey.localeCompare(b.partKey));
  return ok({ boms, parts });
});
