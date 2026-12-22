import { fail, flag, handle, ok, parseIds } from "@/lib/api";
import { query } from "@/lib/db";
import { normalizeMpn } from "@/lib/partKey";

// Finds parts whose MPN / internal PN / description contains the text, and returns
// the quantity used in each selected BOM.
export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  if (q.length < 2) return fail("Type at least 2 characters");
  const bomIds = parseIds(sp.get("bomIds"));
  const includeDnp = flag(sp.get("includeDnp"), false);
  const includeSupplied = flag(sp.get("includeSupplied"), true);
  const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const boms = await query<{ id: number; name: string }>(
    bomIds.length
      ? `SELECT id, name FROM boms WHERE id = ANY($1) ORDER BY lower(name)`
      : `SELECT id, name FROM boms ORDER BY lower(name)`,
    bomIds.length ? [bomIds] : []
  );
  const ids = boms.map((b) => b.id);
  const rows = await query<{
    part_key: string; bom_id: number; qty: number; mpn: string | null;
    internal_pn: string | null; description: string | null; designators: string | null;
  }>(
    `SELECT part_key, bom_id, SUM(qty)::int AS qty, MAX(mpn) AS mpn, MAX(internal_pn) AS internal_pn,
            MAX(description) AS description, STRING_AGG(designators, ', ') AS designators
       FROM bom_lines
      WHERE bom_id = ANY($1)
        AND (part_key ILIKE $2 ESCAPE '\\' OR internal_pn ILIKE $2 ESCAPE '\\' OR mpn ILIKE $2 ESCAPE '\\' OR description ILIKE $2 ESCAPE '\\')
        AND ($3 OR NOT dnp) AND ($4 OR NOT supplied)
      GROUP BY part_key, bom_id`,
    [ids, like, includeDnp, includeSupplied]
  );
  const exactKey = normalizeMpn(q);
  const byPart = new Map<string, {
    partKey: string; mpn: string; internalPn: string; description: string;
    perBom: Record<number, { qty: number; designators: string }>; total: number;
  }>();
  for (const r of rows) {
    let p = byPart.get(r.part_key);
    if (!p) {
      p = {
        partKey: r.part_key, mpn: r.mpn ?? "", internalPn: r.internal_pn ?? "",
        description: r.description ?? "", perBom: {}, total: 0,
      };
      byPart.set(r.part_key, p);
    }
    p.perBom[r.bom_id] = { qty: r.qty, designators: r.designators ?? "" };
    p.total += r.qty;
  }
  const parts = [...byPart.values()].sort(
    (a, b) =>
      Number(b.partKey === exactKey) - Number(a.partKey === exactKey) ||
      a.partKey.localeCompare(b.partKey)
  );
  return ok({ boms, parts, exactKey });
});
