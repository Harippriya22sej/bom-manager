// Pure costing logic: price-break selection and best order quantity.
export interface PriceBreak {
  qty: number;
  price: number;
}

export interface Offer {
  stock: number | null;
  moq: number | null;
  multiple: number | null;
  priceBreaks: PriceBreak[];
}

export interface Quote {
  orderQty: number; // what you would actually buy
  unitPrice: number;
  total: number;
  inStock: boolean; // stock covers the order quantity
  bumped: boolean; // order qty raised above need because it is cheaper / MOQ
}

function unitAt(breaks: PriceBreak[], qty: number): number | null {
  let best: PriceBreak | null = null;
  for (const b of breaks) if (b.qty <= qty && (!best || b.qty > best.qty)) best = b;
  // below the first break: use the lowest-qty break's price
  if (!best && breaks.length) best = [...breaks].sort((a, b) => a.qty - b.qty)[0];
  return best ? best.price : null;
}

/**
 * Cheapest way to buy `need` pieces from one distributor.
 * Considers MOQ, order multiples and buying up to a higher price break when
 * that makes the total cheaper.
 */
export function quote(need: number, offer: Offer | null): Quote | null {
  if (!offer || !offer.priceBreaks.length || need <= 0) return null;
  const moq = Math.max(1, offer.moq ?? 1);
  const mult = Math.max(1, offer.multiple ?? 1);
  const roundUp = (q: number) => Math.ceil(q / mult) * mult;
  const base = roundUp(Math.max(need, moq));
  const candidates = new Set<number>([base]);
  for (const b of offer.priceBreaks) if (b.qty > base) candidates.add(roundUp(b.qty));
  let best: Quote | null = null;
  for (const q of candidates) {
    const unit = unitAt(offer.priceBreaks, q);
    if (unit === null) continue;
    const total = unit * q;
    if (!best || total < best.total - 1e-9) {
      best = {
        orderQty: q,
        unitPrice: unit,
        total,
        inStock: offer.stock === null ? false : offer.stock >= q,
        bumped: q > need,
      };
    }
  }
  return best;
}

/** Pick the cheaper of two quotes, preferring in-stock offers. */
export function pickBest<T extends { quote: Quote | null }>(offers: T[]): T | null {
  const priced = offers.filter((o) => o.quote);
  if (!priced.length) return null;
  const inStock = priced.filter((o) => o.quote!.inStock);
  const pool = inStock.length ? inStock : priced;
  return pool.reduce((a, b) => (b.quote!.total < a.quote!.total ? b : a));
}
