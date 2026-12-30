import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { pickBest, quote, type Quote } from "../lib/costing";
import {
  buildPriceItems,
  detectPriceColumns,
  parsePriceValue,
  priceBomNameFromFile,
} from "../lib/parsePriceBom";
import { readSheet } from "../lib/serverParse";

test("derives clean column names from uploaded filenames", () => {
  assert.equal(priceBomNameFromFile("Customer_Project_01.xlsx"), "Customer_Project_01");
  assert.equal(priceBomNameFromFile("Project Alpha BOM.xls"), "Project Alpha BOM");
  assert.equal(priceBomNameFromFile("Vendor BOM 2026.csv"), "Vendor BOM 2026");
});

test("detects part number and price columns across naming conventions", () => {
  const rows = [
    ["Project: Alpha", "", ""],
    ["Part Number", "Description", "Unit Price (USD)"],
    ["ESP32-WROOM", "Controller", "$4.20"],
  ];
  const det = detectPriceColumns(rows);
  assert.equal(det.headerRow, 1);
  assert.equal(det.mapping.mpn, 0);
  assert.equal(det.mapping.price, 2);

  const det2 = detectPriceColumns([
    ["MPN", "Extended Price", "Cost"],
    ["LM7805", "50.00", "0.45"],
  ]);
  assert.equal(det2.headerRow, 0);
  assert.equal(det2.mapping.mpn, 0);
  assert.equal(det2.mapping.price, 2); // skips "Extended Price" and picks "Cost"
});

test("parses valid prices and rejects blanks or invalid values", () => {
  assert.equal(parsePriceValue("$4.50"), 4.5);
  assert.equal(parsePriceValue("1,234.56 USD"), 1234.56);
  assert.equal(parsePriceValue("0.0045"), 0.0045);
  assert.equal(parsePriceValue(""), null);
  assert.equal(parsePriceValue("   "), null);
  assert.equal(parsePriceValue("-"), null);
  assert.equal(parsePriceValue("N/A"), null);
  assert.equal(parsePriceValue("abc"), null);
  assert.equal(parsePriceValue("-2.50"), null);
  assert.equal(parsePriceValue("0"), null);
});

test("builds deduplicated items with normalized keys and handles edge cases", () => {
  const rows = [
    ["Part No", "Unit Price"],
    ["  esp32-wroom  ", "$4.20"],
    ["", "1.00"], // no part number -> skipped
    ["   ", ""], // empty row -> skipped
    ["STM32F103", ""], // missing price -> skipped, not 0
    ["LM7805", "N/A"], // invalid price -> skipped
    ["ESP32-WROOM", "4.99"], // duplicate -> ignored, keeps first
    ["LM7805", "0.45"], // valid
  ];
  const det = detectPriceColumns(rows);
  const res = buildPriceItems(rows, det.headerRow, det.mapping);

  assert.equal(res.items.length, 2);
  assert.deepEqual(res.items[0], { partKey: "ESP32-WROOM", rawMpn: "esp32-wroom", unitPrice: 4.2 });
  assert.deepEqual(res.items[1], { partKey: "LM7805", rawMpn: "LM7805", unitPrice: 0.45 });
  assert.equal(res.skippedNoPart, 1);
  assert.equal(res.missingPrice, 1);
  assert.equal(res.invalidPrice, 1);
  assert.equal(res.duplicates, 1);
});

test("reads .xls, .xlsx, and .csv files via readSheet", async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["Part Number", "Price"],
    ["ESP32-WROOM", 4.1],
    ["LM7805", 0.48],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "Pricing");

  const xlsBuf = XLSX.write(wb, { bookType: "xls", type: "buffer" }) as Buffer;
  const xlsGrid = await readSheet(xlsBuf, "test.xls");
  assert.equal(xlsGrid.rows.length, 3);
  assert.equal(xlsGrid.rows[1][0], "ESP32-WROOM");
  assert.equal(xlsGrid.rows[1][1], "4.1");

  const csvBuf = Buffer.from("MPN,Cost\nSTM32F103,2.90\n", "utf8");
  const csvGrid = await readSheet(csvBuf, "test.csv");
  assert.equal(csvGrid.rows.length, 2);
  assert.equal(csvGrid.rows[1][0], "STM32F103");
  assert.equal(csvGrid.rows[1][1], "2.9");
});

test("imported BOM prices integrate with pickBest without treating blanks as zero", () => {
  const dkQuote = quote(10, { stock: 100, moq: 1, multiple: 1, priceBreaks: [{ qty: 1, price: 4.5 }] });
  const moQuote = quote(10, { stock: 100, moq: 1, multiple: 1, priceBreaks: [{ qty: 1, price: 4.8 }] });
  const bom1Quote: Quote = { orderQty: 10, unitPrice: 4.2, total: 42, inStock: true, bumped: false };
  const bom2BlankQuote: Quote | null = null;

  const best = pickBest([
    { src: "DigiKey", quote: dkQuote },
    { src: "Mouser", quote: moQuote },
    { src: "Customer BOM", quote: bom1Quote },
    { src: "Blank BOM", quote: bom2BlankQuote },
  ]);
  assert.equal(best?.src, "Customer BOM");
  assert.equal(best?.quote?.total, 42);
});
