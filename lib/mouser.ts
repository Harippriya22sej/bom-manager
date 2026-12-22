// Mouser Search API (API key). Docs: https://api.mouser.com/api/docs/ui/index
import type { DistResult } from "./digikey";
import type { PriceBreak } from "./costing";

export const mouserConfigured = () => !!process.env.MOUSER_API_KEY;

/* eslint-disable @typescript-eslint/no-explicit-any */
function parsePrice(s: string): number {
  // "$0.101", "0,101 €", "1,234.50"
  let t = String(s).replace(/[^\d.,]/g, "");
  if (t.includes(",") && !t.includes(".")) t = t.replace(",", ".");
  else t = t.replace(/,/g, "");
  return Number(t);
}

export async function lookupMouser(mpn: string): Promise<DistResult> {
  if (!mouserConfigured()) return { status: "no_credentials", message: "Mouser API key not set" };
  try {
    const res = await fetch(
      `${process.env.MOUSER_API_BASE || "https://api.mouser.com"}/api/v1/search/partnumber?apiKey=${encodeURIComponent(process.env.MOUSER_API_KEY!)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ SearchByPartRequest: { mouserPartNumber: mpn, partSearchOptions: "Exact" } }),
      }
    );
    if (res.status === 429) return { status: "error", message: "Mouser rate limit reached - try again shortly" };
    if (!res.ok) return { status: "error", message: `Mouser search failed (${res.status})` };
    const j: any = await res.json();
    if (j?.Errors?.length) {
      return { status: "error", message: String(j.Errors[0]?.Message ?? "Mouser error") };
    }
    const parts: any[] = j?.SearchResults?.Parts ?? [];
    const hit =
      parts.find((p) => String(p?.ManufacturerPartNumber ?? "").toUpperCase() === mpn.toUpperCase()) ??
      parts.find((p) => String(p?.MouserPartNumber ?? "").toUpperCase() === mpn.toUpperCase()) ??
      null;
    if (!hit) return { status: "not_found", message: "No exact match on Mouser" };
    const breaks: PriceBreak[] = (hit.PriceBreaks ?? [])
      .map((b: any) => ({ qty: Number(b.Quantity), price: parsePrice(b.Price) }))
      .filter((b: PriceBreak) => b.qty > 0 && Number.isFinite(b.price));
    const stockNum = parseInt(String(hit.AvailabilityInStock ?? hit.Availability ?? "").replace(/[^\d]/g, ""), 10);
    return {
      status: "ok",
      stock: Number.isFinite(stockNum) ? stockNum : null,
      moq: hit.Min ? Number(hit.Min) : null,
      multiple: hit.Mult ? Number(hit.Mult) : null,
      currency: hit.PriceBreaks?.[0]?.Currency ?? "USD",
      priceBreaks: breaks,
      distPn: hit.MouserPartNumber,
      url: hit.ProductDetailUrl,
    };
  } catch (e) {
    return { status: "error", message: (e as Error).message };
  }
}
