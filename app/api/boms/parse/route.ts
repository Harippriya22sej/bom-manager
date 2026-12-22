import { fail, handle, ok } from "@/lib/api";
import { query } from "@/lib/db";
import { detect, nameFromFile } from "@/lib/parseBom";
import { readSheet } from "@/lib/serverParse";

export const maxDuration = 30;

// One file per request keeps each request well under Vercel's ~4.5 MB body limit.
export const POST = handle(async (req: Request) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return fail("No file uploaded");
  if (file.size > 4 * 1024 * 1024) return fail("File is larger than 4 MB");
  const sheet = parseInt(String(form.get("sheet") ?? "0"), 10) || 0;
  let grid;
  try {
    grid = await readSheet(Buffer.from(await file.arrayBuffer()), file.name, sheet);
  } catch {
    return fail(`Could not read "${file.name}". Is it a valid .xlsx or .csv file?`);
  }
  const det = detect(grid.rows);
  const suggestedName = nameFromFile(file.name);
  let exists = false;
  try {
    exists = (await query(`SELECT 1 FROM boms WHERE lower(name)=lower($1)`, [suggestedName])).length > 0;
  } catch {
    /* DB not configured yet - parsing still works */
  }
  return ok({ fileName: file.name, suggestedName, exists, ...grid, detection: det });
});
