// Pure price-BOM parsing helpers (no Node/DOM dependencies) - shared by server and browser.
import { normalizeMpn } from "./partKey";

export type PriceField = "mpn" | "price";

export const PRICE_FIELD_LABELS: Record<PriceField, string> = {
  mpn: "Part Number / MPN",
  price: "Unit Price / Cost",
};

/** Column index per field (-1 = not mapped) */
export type PriceMapping = Record<PriceField, number>;

export interface PriceDetection {
  headerRow: number; // 0-based index into rows, -1 if not found
  headers: string[];
  mapping: PriceMapping;
}

export interface ParsedPriceItem {
  partKey: string;
  rawMpn: string;
  unitPrice: number;
}

export interface BuildPriceResult {
  items: ParsedPriceItem[];
  missingPrice: number;
  invalidPrice: number;
  duplicates: number;
  skippedNoPart: number;
}

const MPN_SYNONYMS = [
  "manufacturer part number",
  "manufacturing part number",
  "mfr part number",
  "mfg part number",
  "manufacturer p n",
  "mpn",
  "part number",
  "part no",
  "partno",
  "part",
  "p n",
  "pn",
];

const PRICE_SYNONYMS = [
  "unit price",
  "unit cost",
  "price",
  "cost",
  "unit price usd",
  "price usd",
  "unit price inr",
  "price inr",
  "each",
  "rate",
];

const EXCLUDE_PRICE_WORDS = /\b(total|ext|extended|amount|qty|quantity)\b/i;

function normHeader(s: unknown): string {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[#_./-]+/g, " ")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchColumn(cells: string[], synonyms: string[], used: Set<number>, excludePattern?: RegExp): number {
  for (const syn of synonyms) {
    const idx = cells.findIndex((c, i) => !used.has(i) && c === syn);
    if (idx >= 0) return idx;
  }
  for (const syn of synonyms) {
    const idx = cells.findIndex(
      (c, i) => !used.has(i) && c.includes(syn) && (!excludePattern || !excludePattern.test(c))
    );
    if (idx >= 0) return idx;
  }
  return -1;
}

/** Auto-detect header row and Part Number / Unit Price columns from a sheet grid. */
export function detectPriceColumns(rows: string[][]): PriceDetection {
  const limit = Math.min(rows.length, 40);
  let headerRow = -1;
  let bestMapping: PriceMapping = { mpn: -1, price: -1 };

  for (let i = 0; i < limit; i++) {
    const cells = rows[i].map(normHeader);
    const used = new Set<number>();
    const mpn = matchColumn(cells, MPN_SYNONYMS, used);
    if (mpn >= 0) used.add(mpn);
    const price = matchColumn(cells, PRICE_SYNONYMS, used, EXCLUDE_PRICE_WORDS);
    if (mpn >= 0 && price >= 0) {
      headerRow = i;
      bestMapping = { mpn, price };
      break;
    }
    if (headerRow < 0 && (mpn >= 0 || price >= 0)) {
      headerRow = i;
      bestMapping = { mpn, price };
    }
  }

  if (headerRow < 0) {
    const guess = rows.findIndex((r) => r.filter((c) => String(c ?? "").trim()).length >= 2);
    return {
      headerRow: guess,
      headers: guess >= 0 ? rows[guess] : [],
      mapping: { mpn: -1, price: -1 },
    };
  }

  return {
    headerRow,
    headers: rows[headerRow] ?? [],
    mapping: bestMapping,
  };
}

/** Parse a price string like "$4.50", "1,234.56", "0.45 USD". Returns null if blank or invalid. */
export function parsePriceValue(raw: unknown): number | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  // Reject common non-numeric placeholders
  if (/^(-|–|—|n\/?a|tbd|none|null)$/i.test(s)) return null;
  const cleaned = s
    .replace(/[$₹€£]/g, "")
    .replace(/\b(usd|inr|eur|gbp)\b/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned || !/^[+-]?\d*(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/** Build deduplicated part-number -> unit-price items from sheet rows and column mapping. */
export function buildPriceItems(
  rows: string[][],
  headerRow: number,
  mapping: PriceMapping
): BuildPriceResult {
  const items: ParsedPriceItem[] = [];
  let missingPrice = 0;
  let invalidPrice = 0;
  let duplicates = 0;
  let skippedNoPart = 0;

  if (headerRow < 0 || mapping.mpn < 0 || mapping.price < 0) {
    return { items, missingPrice, invalidPrice, duplicates, skippedNoPart };
  }

  const seen = new Map<string, number>(); // partKey -> index in items
  const get = (r: string[], idx: number) => (idx >= 0 ? String(r[idx] ?? "").trim() : "");

  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => !String(c ?? "").trim())) continue;

    const rawMpn = get(r, mapping.mpn);
    const rawPrice = get(r, mapping.price);

    if (!rawMpn) {
      skippedNoPart++;
      continue;
    }

    const partKey = normalizeMpn(rawMpn);
    if (!partKey) {
      skippedNoPart++;
      continue;
    }

    if (!rawPrice) {
      missingPrice++;
      continue;
    }

    const unitPrice = parsePriceValue(rawPrice);
    if (unitPrice === null) {
      invalidPrice++;
      continue;
    }

    if (seen.has(partKey)) {
      duplicates++;
      continue;
    }

    seen.set(partKey, items.length);
    items.push({
      partKey,
      rawMpn: rawMpn.replace(/\s+/g, " ").trim(),
      unitPrice,
    });
  }

  return { items, missingPrice, invalidPrice, duplicates, skippedNoPart };
}

/** Derive a clean BOM pricing column name from an uploaded filename. */
export function priceBomNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").trim() || fileName;
}
