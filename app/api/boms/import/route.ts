import { fail, handle, ok } from "@/lib/api";
import { withTx } from "@/lib/db";
import type { ParsedLine } from "@/lib/parseBom";

interface InBom {
  name: string;
  revision?: string;
  sourceFile?: string;
  replace?: boolean;
  lines: ParsedLine[];
}

export const maxDuration = 60;

export const POST = handle(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { boms?: InBom[] } | null;
  if (!body?.boms?.length) return fail("Nothing to import");
  if (body.boms.some((b) => !String(b.name ?? "").trim())) return fail("Every BOM needs a name");
  const results = await withTx(async (q) => {
    const out: { name: string; id?: number; lines?: number; skipped?: string }[] = [];
    for (const b of body.boms!) {
      const name = String(b.name ?? "").trim();
      if (!Array.isArray(b.lines) || !b.lines.length) {
        out.push({ name, skipped: "no valid lines" });
        continue;
      }
      const existing = await q<{ id: number }>(`SELECT id FROM boms WHERE lower(name)=lower($1)`, [name]);
      if (existing.length && !b.replace) {
        out.push({ name, skipped: "already exists" });
        continue;
      }
      if (existing.length) await q(`DELETE FROM boms WHERE id=$1`, [existing[0].id]);
      const [bom] = await q<{ id: number }>(
        `INSERT INTO boms (name, revision, source_file) VALUES ($1,$2,$3) RETURNING id`,
        [name, b.revision?.trim() || null, b.sourceFile ?? null]
      );
      // bulk insert in chunks
      const CH = 200;
      for (let i = 0; i < b.lines.length; i += CH) {
        const chunk = b.lines.slice(i, i + CH);
        const params: unknown[] = [];
        const values = chunk.map((l, k) => {
          const o = k * 12;
          params.push(
            bom.id, l.partKey, l.mpn || null, l.internalPn || null, l.description || null,
            l.designators || null, Math.max(1, Math.round(l.qty)), l.package || null,
            l.note || null, !!l.dnp, !!l.supplied, !!l.unmatched
          );
          return `(${Array.from({ length: 12 }, (_, n) => `$${o + n + 1}`).join(",")})`;
        });
        await q(
          `INSERT INTO bom_lines (bom_id, part_key, mpn, internal_pn, description, designators, qty, package, note, dnp, supplied, unmatched)
           VALUES ${values.join(",")}`,
          params
        );
      }
      out.push({ name, id: bom.id, lines: b.lines.length });
    }
    return out;
  });
  return ok({ results });
});
