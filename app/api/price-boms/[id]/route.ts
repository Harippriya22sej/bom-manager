import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isInteger(id)) return fail("Bad id");
  const b = (await req.json().catch(() => null)) as { name?: string } | null;
  const name = b?.name?.trim();
  if (!name) return fail("Name cannot be empty");
  try {
    const res = await query<{ id: number }>(
      `UPDATE price_boms SET name=$1 WHERE id=$2 RETURNING id`,
      [name, id]
    );
    if (!res.length) return fail("Imported BOM not found", 404);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      return fail("Another imported BOM already has that name");
    }
    throw e;
  }
  return ok({ ok: true, name });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isInteger(id)) return fail("Bad id");
  await query(`DELETE FROM price_boms WHERE id=$1`, [id]);
  return ok({ ok: true });
});
