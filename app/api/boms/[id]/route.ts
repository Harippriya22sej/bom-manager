import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isInteger(id)) return fail("Bad id");
  const b = (await req.json()) as { name?: string; revision?: string; build_qty?: number };
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (b.name !== undefined) {
    if (!b.name.trim()) return fail("Name cannot be empty");
    vals.push(b.name.trim());
    sets.push(`name=$${vals.length}`);
  }
  if (b.revision !== undefined) {
    vals.push(b.revision.trim() || null);
    sets.push(`revision=$${vals.length}`);
  }
  if (b.build_qty !== undefined) {
    const n = Math.max(0, Math.round(Number(b.build_qty)));
    if (!Number.isFinite(n)) return fail("Bad build quantity");
    vals.push(n);
    sets.push(`build_qty=$${vals.length}`);
  }
  if (!sets.length) return fail("Nothing to update");
  vals.push(id);
  try {
    await query(`UPDATE boms SET ${sets.join(",")} WHERE id=$${vals.length}`, vals);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return fail("Another BOM already has that name");
    throw e;
  }
  return ok({ ok: true });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isInteger(id)) return fail("Bad id");
  await query(`DELETE FROM boms WHERE id=$1`, [id]);
  return ok({ ok: true });
});
