// Server-side spreadsheet reading (exceljs + xlsx for .xls). Returns plain string grids.
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";

function cellToString(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if ("result" in o) return cellToString(o.result as ExcelJS.CellValue);
    if ("text" in o) return cellToString(o.text as ExcelJS.CellValue);
    if ("error" in o) return "";
  }
  return String(v);
}

export interface SheetGrid {
  sheetNames: string[];
  sheet: number;
  rows: string[][];
}

export async function readSheet(
  data: Buffer | ArrayBuffer,
  fileName: string,
  sheet = 0
): Promise<SheetGrid> {
  if (/\.xls$/i.test(fileName)) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const wb = XLSX.read(buf, { type: "buffer" });
    const sheetNames = wb.SheetNames;
    const idx = Math.min(Math.max(sheet, 0), Math.max(0, sheetNames.length - 1));
    const ws = sheetNames[idx] ? wb.Sheets[sheetNames[idx]] : undefined;
    const rawRows = ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "" }) : [];
    const rows = rawRows.map((r) =>
      Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []
    );
    return { sheetNames, sheet: idx, rows };
  }
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(fileName)) {
    const { Readable } = await import("node:stream");
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    await wb.csv.read(Readable.from(buf));
  } else {
    await wb.xlsx.load(data as ArrayBuffer);
  }
  const sheetNames = wb.worksheets.map((w) => w.name);
  const ws = wb.worksheets[Math.min(Math.max(sheet, 0), wb.worksheets.length - 1)];
  const rows: string[][] = [];
  if (ws) {
    const cols = ws.columnCount;
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const arr: string[] = [];
      for (let c = 1; c <= cols; c++) arr.push(cellToString(row.getCell(c).value).trim());
      rows[n - 1] = arr;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  }
  return { sheetNames, sheet: Math.max(0, sheetNames.indexOf(ws?.name ?? "")), rows };
}
