import ExcelJS from "exceljs";
import { fail, handle } from "@/lib/api";

// Receives exactly what is on screen and returns an .xlsx file.
export const POST = handle(async (req: Request) => {
  const b = (await req.json().catch(() => null)) as {
    sheetName?: string;
    headers?: string[];
    rows?: (string | number | null)[][];
  } | null;
  if (!b?.headers?.length || !Array.isArray(b.rows)) return fail("Nothing to export");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet((b.sheetName || "Report").replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  ws.addRow(b.headers).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of b.rows) ws.addRow(r);
  b.headers.forEach((h, i) => {
    const longest = Math.max(h.length, ...b.rows!.slice(0, 300).map((r) => String(r[i] ?? "").length));
    ws.getColumn(i + 1).width = Math.min(60, Math.max(8, longest + 2));
  });
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="export.xlsx"',
    },
  });
});
