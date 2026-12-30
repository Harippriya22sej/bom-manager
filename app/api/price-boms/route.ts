import { fail, handle, ok } from "@/lib/api";
import { query, withTx } from "@/lib/db";
import type { ParsedPriceItem } from "@/lib/parsePriceBom";
import { normalizeMpn } from "@/lib/partKey";

interface InPriceBom {
  name: string;
  sourceFile?: string;
  mode?: "create" | "update" | "new_copy";
  items: ParsedPriceItem[];
}

export const maxDuration = 60;

export const GET = handle(async () => {
  const boms = await query<{
    id: number;
    name: string;
    source_file: string | null;
    currency: string;
    imported_at: string;
  }>(`SELECT id, name, source_file, currency, imported_at FROM price_boms ORDER BY imported_at ASC, id ASC`);

  if (!boms.length) return ok({ priceBoms: [] });

  const ids = boms.map((b) => b.id);
  const items = await query<{
    price_bom_id: number;
    part_key: string;
    unit_price: number;
  }>(`SELECT price_bom_id, part_key, unit_price FROM price_bom_items WHERE price_bom_id = ANY($1)`, [ids]);

  const byBom = new Map<number, Record<string, number>>();
  const counts = new Map<number, number>();
  for (const it of items) {
    let map = byBom.get(it.price_bom_id);
    if (!map) {
      map = {};
      byBom.set(it.price_bom_id, map);
    }
    map[it.part_key] = Number(it.unit_price);
    counts.set(it.price_bom_id, (counts.get(it.price_bom_id) ?? 0) + 1);
  }

  return ok({
    priceBoms: boms.map((b) => ({
      id: b.id,
      name: b.name,
      sourceFile: b.source_file,
      currency: b.currency,
      importedAt: b.imported_at,
      itemCount: counts.get(b.id) ?? 0,
      prices: byBom.get(b.id) ?? {},
    })),
  });
});

export const POST = handle(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { boms?: InPriceBom[] } | null;
  if (!body?.boms?.length) return fail("Nothing to import");
  if (body.boms.some((b) => !String(b.name ?? "").trim())) return fail("Every imported BOM needs a name");

  const results = await withTx(async (q) => {
    const out: {
      name: string;
      id?: number;
      count?: number;
      action?: "created" | "updated" | "copied";
      skipped?: string;
    }[] = [];

    for (const b of body.boms!) {
      let name = String(b.name ?? "").trim();
      const rawItems = Array.isArray(b.items) ? b.items : [];
      // Re-normalize and deduplicate defensively on the server
      const deduped = new Map<string, ParsedPriceItem>();
      for (const it of rawItems) {
        const rawMpn = String(it.rawMpn ?? "").trim();
        const partKey = normalizeMpn(it.partKey || rawMpn);
        const unitPrice = Number(it.unitPrice);
        if (!partKey || !Number.isFinite(unitPrice) || unitPrice <= 0) continue;
        if (!deduped.has(partKey)) {
          deduped.set(partKey, { partKey, rawMpn: rawMpn || partKey, unitPrice });
        }
      }
      const validItems = Array.from(deduped.values());
      if (!validItems.length) {
        out.push({ name, skipped: "no valid priced parts" });
        continue;
      }

      const mode = b.mode ?? "create";
      const existing = await q<{ id: number; name: string }>(
        `SELECT id, name FROM price_boms WHERE lower(name)=lower($1)`,
        [name]
      );

      let bomId: number;
      let action: "created" | "updated" | "copied" = "created";

      if (existing.length) {
        if (mode === "update") {
          bomId = existing[0].id;
          await q(`DELETE FROM price_bom_items WHERE price_bom_id=$1`, [bomId]);
          await q(
            `UPDATE price_boms SET source_file=$1, imported_at=now() WHERE id=$2`,
            [b.sourceFile ?? null, bomId]
          );
          action = "updated";
        } else if (mode === "new_copy") {
          const base = name;
          let suffix = 2;
          while (
            (await q<{ id: number }>(`SELECT id FROM price_boms WHERE lower(name)=lower($1)`, [`${base} (${suffix})`])).length
          ) {
            suffix++;
          }
          name = `${base} (${suffix})`;
          const [inserted] = await q<{ id: number }>(
            `INSERT INTO price_boms (name, source_file) VALUES ($1,$2) RETURNING id`,
            [name, b.sourceFile ?? null]
          );
          bomId = inserted.id;
          action = "copied";
        } else {
          out.push({ name, skipped: "already exists" });
          continue;
        }
      } else {
        const [inserted] = await q<{ id: number }>(
          `INSERT INTO price_boms (name, source_file) VALUES ($1,$2) RETURNING id`,
          [name, b.sourceFile ?? null]
        );
        bomId = inserted.id;
      }

      const CH = 200;
      for (let i = 0; i < validItems.length; i += CH) {
        const chunk = validItems.slice(i, i + CH);
        const params: unknown[] = [];
        const values = chunk.map((it, k) => {
          const o = k * 4;
          params.push(bomId, it.partKey, it.rawMpn, it.unitPrice);
          return `($${o + 1},$${o + 2},$${o + 3},$${o + 4})`;
        });
        await q(
          `INSERT INTO price_bom_items (price_bom_id, part_key, raw_mpn, unit_price) VALUES ${values.join(",")}`,
          params
        );
      }

      out.push({ name, id: bomId, count: validItems.length, action });
    }

    return out;
  });

  return ok({ results });
});
