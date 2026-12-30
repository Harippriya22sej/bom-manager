import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";
import { detectPriceColumns, priceBomNameFromFile } from "@/lib/parsePriceBom";
import { readSheet } from "@/lib/serverParse";

export const maxDuration = 30;

const SUPPORTED_RE = /\.(xlsx|xls|csv)$/i;

export const POST = handle(async (req: Request) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return fail("No file uploaded");
  if (!SUPPORTED_RE.test(file.name)) {
    return fail(`Unsupported file format "${file.name}". Please upload .xlsx, .xls, or .csv files.`);
  }
  if (file.size > 4 * 1024 * 1024) return fail("File is larger than 4 MB");

  const sheet = parseInt(String(form.get("sheet") ?? "0"), 10) || 0;
  let grid;
  try {
    grid = await readSheet(Buffer.from(await file.arrayBuffer()), file.name, sheet);
  } catch {
    return fail(`Could not read "${file.name}". Is it a valid .xlsx, .xls, or .csv file?`);
  }

  if (!grid.rows.length) {
    return fail(`"${file.name}" appears to be empty.`);
  }

  const detection = detectPriceColumns(grid.rows);
  const suggestedName = priceBomNameFromFile(file.name);

  let existing: { id: number; name: string } | null = null;
  try {
    const found = await query<{ id: number; name: string }>(
      `SELECT id, name FROM price_boms WHERE lower(name)=lower($1)`,
      [suggestedName]
    );
    if (found.length) existing = found[0];
  } catch {
    /* DB not migrated yet - parsing still works */
  }

  return ok({
    fileName: file.name,
    suggestedName,
    exists: !!existing,
    existingId: existing?.id ?? null,
    existingName: existing?.name ?? null,
    ...grid,
    detection,
  });
});
