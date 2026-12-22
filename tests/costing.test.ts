import { test } from "node:test";
import assert from "node:assert/strict";
import { pickBest, quote } from "../lib/costing";

const offer = (stock: number, breaks: [number, number][], moq = 1, multiple = 1) => ({
  stock, moq, multiple, priceBreaks: breaks.map(([qty, price]) => ({ qty, price })),
});

test("uses the price break that applies to the quantity", () => {
  const q = quote(120, offer(5000, [[1, 0.1], [100, 0.05], [1000, 0.02]]))!;
  assert.equal(q.orderQty, 120);
  assert.equal(q.unitPrice, 0.05);
  assert.ok(Math.abs(q.total - 6) < 1e-9);
});

test("raises to MOQ and pack multiple", () => {
  const q = quote(3, offer(5000, [[10, 0.5]], 10, 5))!;
  assert.equal(q.orderQty, 10);
  assert.equal(q.bumped, true);
  const q2 = quote(11, offer(5000, [[1, 1]], 1, 5))!;
  assert.equal(q2.orderQty, 15);
});

test("buys up to a higher break when that is cheaper in total", () => {
  // 900 x 0.10 = 90, but 1000 x 0.05 = 50
  const q = quote(900, offer(5000, [[1, 0.1], [1000, 0.05]]))!;
  assert.equal(q.orderQty, 1000);
  assert.ok(Math.abs(q.total - 50) < 1e-9);
});

test("flags insufficient stock and prefers in-stock offers", () => {
  const a = { src: "A", quote: quote(100, offer(10, [[1, 0.01]])) };
  const b = { src: "B", quote: quote(100, offer(500, [[1, 0.5]])) };
  assert.equal(a.quote!.inStock, false);
  assert.equal(pickBest([a, b])!.src, "B");
});

test("no price data gives no quote", () => {
  assert.equal(quote(10, null), null);
  assert.equal(quote(10, offer(5, [])), null);
});
