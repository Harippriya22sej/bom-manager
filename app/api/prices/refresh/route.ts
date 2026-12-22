import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";
import { lookupDigikey, digikeyConfigured, type DistResult } from "@/lib/digikey";
import { lookupMouser, mouserConfigured } from "@/lib/mouser";

export const maxDuration = 60;

const FRESH_MS = 24 * 3600 * 1000;

async function save(source: string, partKey: string, r: DistResult) {
  await query(
    `INSERT INTO part_cache (source, part_key, status, message, stock, moq, multiple, currency, price_breaks, dist_pn, url, fetched_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
     ON CONFLICT (source, part_key) DO UPDATE SET
       status=EXCLUDED.status, message=EXCLUDED.message, stock=EXCLUDED.stock, moq=EXCLUDED.moq,
       multiple=EXCLUDED.multiple, currency=EXCLUDED.currency, price_breaks=EXCLUDED.price_breaks,
       dist_pn=EXCLUDED.dist_pn, url=EXCLUDED.url, fetched_at=now()`,
    [
      source, partKey, r.status, r.message ?? null, r.stock ?? null, r.moq ?? null, r.multiple ?? null,
      r.currency ?? null, JSON.stringify(r.priceBreaks ?? []), r.distPn ?? null, r.url ?? null,
    ]
  );
}

// The browser calls this in small batches (<= 5 parts) so each request stays short.
export const POST = handle(async (req: Request) => {
  const b = (await req.json().catch(() => null)) as { partKeys?: string[]; force?: boolean } | null;
  const keys = (b?.partKeys ?? []).filter((k) => k && !k.startsWith("NOMPN:")).slice(0, 5);
  if (!keys.length) return fail("No part numbers to look up");
  if (!digikeyConfigured() && !mouserConfigured()) {
    return fail("Neither DIGIKEY_* nor MOUSER_API_KEY is configured on the server.", 400);
  }
  const cached = await query<{ source: string; part_key: string; fetched_at: Date }>(
    `SELECT source, part_key, fetched_at FROM part_cache WHERE part_key = ANY($1) AND status IN ('ok','not_found')`,
    [keys]
  );
  const fresh = new Set(
    cached.filter((c) => Date.now() - new Date(c.fetched_at).getTime() < FRESH_MS).map((c) => `${c.source}|${c.part_key}`)
  );
  const done: { partKey: string; digikey?: string; mouser?: string }[] = [];
  for (const k of keys) {
    const entry: { partKey: string; digikey?: string; mouser?: string } = { partKey: k };
    if (digikeyConfigured()) {
      if (!b?.force && fresh.has(`digikey|${k}`)) entry.digikey = "cached";
      else {
        const r = await lookupDigikey(k);
        await save("digikey", k, r);
        entry.digikey = r.status;
      }
    }
    if (mouserConfigured()) {
      if (!b?.force && fresh.has(`mouser|${k}`)) entry.mouser = "cached";
      else {
        const r = await lookupMouser(k);
        await save("mouser", k, r);
        entry.mouser = r.status;
      }
    }
    done.push(entry);
  }
  return ok({ done });
});
