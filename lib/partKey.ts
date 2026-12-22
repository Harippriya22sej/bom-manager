/** Normalise a manufacturer part number so spelling differences don't split a part. */
export function normalizeMpn(v: string | null | undefined): string {
  return (v ?? "")
    .toString()
    .replace(/[\u00a0\u200b]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export function normalizeDesc(v: string | null | undefined): string {
  return (v ?? "").toString().replace(/\s+/g, " ").trim().toUpperCase();
}
