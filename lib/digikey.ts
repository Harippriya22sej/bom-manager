// DigiKey Product Information API v4 (OAuth2 client-credentials).
// Docs: https://developer.digikey.com/products/product-information-v4
import type { PriceBreak } from "./costing";

export interface DistResult {
  status: "ok" | "not_found" | "error" | "no_credentials";
  message?: string;
  stock?: number | null;
  moq?: number | null;
  multiple?: number | null;
  currency?: string;
  priceBreaks?: PriceBreak[];
  distPn?: string;
  url?: string;
}

const BASE = () => process.env.DIGIKEY_API_BASE || "https://api.digikey.com";
let token: { value: string; exp: number } | null = null;

export const digikeyConfigured = () =>
  !!(process.env.DIGIKEY_CLIENT_ID && process.env.DIGIKEY_CLIENT_SECRET);

async function getToken(): Promise<string> {
  if (token && token.exp > Date.now() + 30_000) return token.value;
  const res = await fetch(`${BASE()}/v1/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DIGIKEY_CLIENT_ID!,
      client_secret: process.env.DIGIKEY_CLIENT_SECRET!,
      grant_type: "client_credentials",
    }),
  });
  if (!res.ok) throw new Error(`DigiKey auth failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return token.value;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toResult(p: any): DistResult {
  const variations: any[] = p?.ProductVariations ?? [];
  // prefer a cut-tape / tape-and-reel style variation that has pricing
  const withPricing = variations.filter((v) => (v?.StandardPricing ?? []).length);
  const pref =
    withPricing.find((v) => /cut tape/i.test(v?.PackageType?.Name ?? "")) ?? withPricing[0];
  const breaks: PriceBreak[] = (pref?.StandardPricing ?? p?.StandardPricing ?? [])
    .map((b: any) => ({ qty: Number(b.BreakQuantity), price: Number(b.UnitPrice) }))
    .filter((b: PriceBreak) => b.qty > 0 && Number.isFinite(b.price));
  const stock =
    typeof p?.QuantityAvailable === "number"
      ? p.QuantityAvailable
      : typeof pref?.QuantityAvailableforPackageType === "number"
        ? pref.QuantityAvailableforPackageType
        : null;
  return {
    status: "ok",
    stock,
    moq: pref?.MinimumOrderQuantity ?? null,
    multiple: pref?.StandardPackage ?? null,
    currency: "USD",
    priceBreaks: breaks,
    distPn: pref?.DigiKeyProductNumber,
    url: p?.ProductUrl,
  };
}

export async function lookupDigikey(mpn: string): Promise<DistResult> {
  if (!digikeyConfigured()) return { status: "no_credentials", message: "DigiKey API keys not set" };
  try {
    const t = await getToken();
    const headers = {
      Authorization: `Bearer ${t}`,
      "X-DIGIKEY-Client-Id": process.env.DIGIKEY_CLIENT_ID!,
      "X-DIGIKEY-Locale-Site": "US",
      "X-DIGIKEY-Locale-Language": "en",
      "X-DIGIKEY-Locale-Currency": "USD",
      "Content-Type": "application/json",
    };
    // 1) product details by (manufacturer) part number
    let res = await fetch(`${BASE()}/products/v4/search/${encodeURIComponent(mpn)}/productdetails`, { headers });
    if (res.ok) {
      const j: any = await res.json();
      if (j?.Product) return toResult(j.Product);
    } else if (res.status === 429) {
      return { status: "error", message: "DigiKey rate limit reached - try again shortly" };
    } else if (res.status !== 404) {
      // fall through to keyword search for other failures
    }
    // 2) keyword search fallback, exact manufacturer part number match
    res = await fetch(`${BASE()}/products/v4/search/keyword`, {
      method: "POST",
      headers,
      body: JSON.stringify({ Keywords: mpn, Limit: 10, Offset: 0 }),
    });
    if (res.status === 429) return { status: "error", message: "DigiKey rate limit reached - try again shortly" };
    if (!res.ok) return { status: "error", message: `DigiKey search failed (${res.status})` };
    const j: any = await res.json();
    const products: any[] = j?.Products ?? [];
    const hit =
      products.find((p) => String(p?.ManufacturerProductNumber ?? "").toUpperCase() === mpn.toUpperCase()) ??
      null;
    return hit ? toResult(hit) : { status: "not_found", message: "No exact match on DigiKey" };
  } catch (e) {
    return { status: "error", message: (e as Error).message };
  }
}
