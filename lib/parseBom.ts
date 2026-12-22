// Pure BOM parsing helpers (no Node/DOM dependencies) - shared by server and browser.
import { normalizeDesc, normalizeMpn } from "./partKey";

export type Field =
  | "mpn"
  | "internalPn"
  | "description"
  | "designators"
  | "qty"
  | "package"
  | "note";

export const FIELD_LABELS: Record<Field, string> = {
  mpn: "Manufacturer part number",
  internalPn: "Internal part number",
  description: "Description",
  designators: "Designators",
  qty: "Quantity",
  package: "Package",
  note: "Note",
};

/** column index per field (-1 = not mapped) */
export type Mapping = Record<Field, number>;

export interface ParsedLine {
  mpn: string;
  partKey: string;
  internalPn: string;
  description: string;
  designators: string;
  qty: number;
  package: string;
  note: string;
  dnp: boolean;
  supplied: boolean;
  unmatched: boolean;
}

export interface Detection {
  headerRow: number; // 0-based index into rows, -1 if not found
  headers: string[];
  mapping: Mapping;
}

const SYNONYMS: Record<Field, string[]> = {
  // order = priority (first match wins)
  mpn: [
    "manufacturing part number",
    "manufacturer part number",
    "manufacturer p/n",
    "mfr part number",
    "mfg part number",
    "mpn",
    "part number",
  ],
  internalPn: ["internal pn", "internal part number", "hylio pn", "item number", "name"],
  description: ["description"],
  designators: ["designator", "designators", "reference", "references", "ref des", "refdes"],
  qty: ["quantity", "qty"],
  package: ["package", "footprint"],
  note: ["note", "notes"],
};

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function detect(rows: string[][]): Detection {
  const limit = Math.min(rows.length, 40);
  let headerRow = -1;
  for (let i = 0; i < limit; i++) {
    const cells = rows[i].map(norm);
    const hasDes = cells.some((c) => SYNONYMS.designators.includes(c));
    const hasQty = cells.some((c) => SYNONYMS.qty.includes(c));
    if (hasDes && hasQty) {
      headerRow = i;
      break;
    }
  }
  const empty: Mapping = {
    mpn: -1, internalPn: -1, description: -1, designators: -1, qty: -1, package: -1, note: -1,
  };
  if (headerRow < 0) {
    const guess = rows.findIndex((r) => r.filter((c) => c.trim()).length >= 4);
    return { headerRow: guess, headers: guess >= 0 ? rows[guess] : [], mapping: empty };
  }
  const headers = rows[headerRow];
  const cells = headers.map(norm);
  const mapping = { ...empty };
  const used = new Set<number>();
  for (const f of Object.keys(SYNONYMS) as Field[]) {
    for (const syn of SYNONYMS[f]) {
      const idx = cells.findIndex((c, i) => c === syn && !used.has(i));
      if (idx >= 0) {
        mapping[f] = idx;
        used.add(idx);
        break;
      }
    }
  }
  return { headerRow, headers, mapping };
}

const DNP_RE = /\b(dnp|dnf|dni|do not (fit|populate|install)|not (fitted|populated|installed)|no ?fit)\b/i;
const SUPPLIED_RE = /(consign|supplied by|customer supplied|free issue)/i;

export interface BuildResult {
  lines: ParsedLine[];
  skipped: number;
}

/** Turn raw sheet rows into BOM lines using the chosen header row + column mapping. */
export function buildLines(rows: string[][], headerRow: number, m: Mapping): BuildResult {
  const lines: ParsedLine[] = [];
  let skipped = 0;
  if (headerRow < 0 || m.qty < 0) return { lines, skipped };
  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => !String(c ?? "").trim())) continue;
    const qtyStr = get(r, m.qty).replace(/,/g, "");
    const qty = Number(qtyStr);
    // footer rows ("Approved", "Notes" ...) have no numeric quantity
    if (!qtyStr || !Number.isFinite(qty) || qty <= 0) {
      skipped++;
      continue;
    }
    const mpn = get(r, m.mpn);
    const description = get(r, m.description);
    const note = get(r, m.note);
    const unmatched = !mpn;
    const partKey = unmatched ? `NOMPN:${normalizeDesc(description) || "UNKNOWN"}` : normalizeMpn(mpn);
    lines.push({
      mpn: mpn.replace(/\s+/g, " "),
      partKey,
      internalPn: get(r, m.internalPn),
      description,
      designators: get(r, m.designators).replace(/\s*[\r\n]+\s*/g, ", "),
      qty: Math.round(qty),
      package: get(r, m.package),
      note,
      dnp: DNP_RE.test(note) || DNP_RE.test(get(r, m.designators)),
      supplied: SUPPLIED_RE.test(note),
      unmatched,
    });
  }
  return { lines, skipped };
}

/** "BOM_ACM_CARRIER_V4.3.xlsx" -> "ACM_CARRIER_V4.3" */
export function nameFromFile(file: string): string {
  return file.replace(/\.[^.]+$/, "").replace(/^bom[_\- ]+/i, "").trim() || file;
}
