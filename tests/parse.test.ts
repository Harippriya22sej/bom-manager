import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildLines, detect, nameFromFile } from "../lib/parseBom";
import { readSheet } from "../lib/serverParse";

async function altiumSheet(headerRow: string[], data: (string | number | null)[][], preamble = 8) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  for (let i = 0; i < preamble; i++) ws.addRow([null, null, i === 1 ? "Component BOM list" : null]);
  ws.addRow(headerRow);
  for (const r of data) ws.addRow(r);
  ws.addRow([null, "Approved"]);
  ws.addRow([null, null, "Notes"]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test("Altium export with preamble and footer", async () => {
  const buf = await altiumSheet(
    [null, "#", "NOTE", "Hylio PN", "Comment", "Description", "Designator", "Quantity", "Component Value", "Manufacturing Part Number", "Package"] as never,
    [
      [null, "1", null, "C00-014", "1uF", "CAP CER 1UF", "C1", "1", "1uF", " cc0603krx5r9bb105 ", "0603"],
      [null, "2", "CONSIGN", "J00-133", "J", "CONN", "J1, J2", "2", "x", "ACES-52431", "PTH"],
      [null, "3", null, "X00-1", "x", "IC without MPN", "U1", "1", "", "", ""],
    ]
  );
  const grid = await readSheet(buf, "BOM_TEST_V1.xlsx");
  const det = detect(grid.rows);
  assert.equal(det.headerRow, 8);
  assert.equal(det.headers[det.mapping.mpn], "Manufacturing Part Number");
  assert.equal(det.headers[det.mapping.internalPn], "Hylio PN");
  const { lines } = buildLines(grid.rows, det.headerRow, det.mapping);
  assert.equal(lines.length, 3); // footer rows skipped
  assert.equal(lines[0].partKey, "CC0603KRX5R9BB105");
  assert.equal(lines[1].supplied, true);
  assert.equal(lines[2].unmatched, true);
  assert.ok(lines[2].partKey.startsWith("NOMPN:"));
});

test("Altium 'Part Number' layout with header on row 1", async () => {
  const buf = await altiumSheet(
    ["Comment", "Description", "Part Number", "Designator", "Footprint", "LibRef", "Quantity"],
    [["0.1uF", "CAP", "AC0805KKX7R8BB105", "C9, C13, C29", "SM/C0805", "C00-092", "3"]],
    0
  );
  const grid = await readSheet(buf, "x.xlsx");
  const det = detect(grid.rows);
  assert.equal(det.headerRow, 0);
  const { lines } = buildLines(grid.rows, det.headerRow, det.mapping);
  assert.equal(lines[0].qty, 3);
  assert.equal(lines[0].mpn, "AC0805KKX7R8BB105");
});

test("DNP detection and file naming", () => {
  const rows = [["Designator", "Quantity", "Part Number", "Note"], ["R1", "1", "RC1", "DNP"], ["R2", "2", "RC2", ""]];
  const d = detect(rows);
  const { lines } = buildLines(rows, d.headerRow, d.mapping);
  assert.equal(lines[0].dnp, true);
  assert.equal(lines[1].dnp, false);
  assert.equal(nameFromFile("BOM_ACM_CARRIER_V4.3.xlsx"), "ACM_CARRIER_V4.3");
});
