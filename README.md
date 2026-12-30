# BOM Manager

Import many BOMs (Altium-style Excel/CSV), see where a part is used and how many, produce a full
part-by-BOM report, and cost builds with live DigiKey, Mouser, and TME stock and price breaks.

Stack: Next.js 15 (App Router, TypeScript) · Postgres (Neon) · Tailwind · exceljs · `pg`.

## Pages

| Page | What it does |
|---|---|
| **BOMs** | Drop any number of `.xlsx` / `.csv` files. Header row and columns are auto-detected and can be corrected before import. Re-importing a BOM with the same name replaces it (you confirm). |
| **Part search** | Type a part number (or part of one). Tick BOMs individually or **Select all**. Shows qty per BOM, designators and a total. Export to Excel. |
| **Full report** | Every part across the selected BOMs: description, qty in each BOM (– = unused), total. Sort, filter, export to Excel. |
| **Costing** | Enter how many of each board you will build (+ overage %). Fetches DigiKey/Mouser/TME stock and price breaks, applies MOQ / pack multiples / "buy up to the next price break if cheaper", picks the best in-stock source, totals in USD or INR. |
| **Settings** | Shows which keys/passwords are configured. |

Part identity = manufacturer part number (trimmed, upper-cased). Lines with no part number are kept,
grouped by description and flagged "no part number" (they cannot be priced). Lines noted DNP, and
lines noted *CONSIGN* / *Supplied by …*, are flagged: DNP is excluded by default, consigned lines are
counted in reports but excluded from costing by default (toggles on each page).

## Run locally

```bash
npm install
cp .env.example .env.local     # fill in DATABASE_URL at least
npm run migrate                # creates tables (also runs automatically on every build)
npm run dev                    # http://localhost:3000
npm test                       # unit tests
```

Any Postgres works locally (`postgres://user:pass@localhost:5432/bom`).

## Deploy on Vercel

1. Push this folder to a GitHub repo.
2. Vercel → **Add New → Project** → import the repo (framework is auto-detected as Next.js).
3. In the project: **Storage → Create / Connect → Neon (Postgres)**. This sets `DATABASE_URL`.
4. **Settings → Environment Variables**, add:
   - `APP_PASSWORD` – login password (leave empty = no login, anyone with the URL gets in)
   - `AUTH_SECRET` – random string, e.g. `openssl rand -hex 32`
   - `DIGIKEY_CLIENT_ID`, `DIGIKEY_CLIENT_SECRET` – from https://developer.digikey.com (Product Information v4 API; create an app with the *client credentials* grant)
   - `MOUSER_API_KEY` – from your Mouser account (Search API)
   - `TME_API_TOKEN`, `TME_APP_SECRET` – from your TME Developer account
5. Deploy. Tables are created by `npm run build` (`scripts/migrate.mjs`, idempotent).
   Preview deployments use the same database unless you scope `DATABASE_URL` per environment.

## Things to know

- **DigiKey / Mouser / TME code is tested only against mocked responses.** It follows the published
  v4 / Search API formats, but it has never talked to the real services. Expect to tweak field names if
  an API differs; the mapping is in `lib/digikey.ts` and `lib/mouser.ts`. Without keys, every other
  feature works and the costing page tells you prices are unavailable.
- Prices are USD list prices, cached 24 h in the `part_cache` table. Lookups run from the browser in
  batches of 5 parts per request so each serverless call stays short. Mouser allows roughly 30 calls/min,
  so large BOMs take a while; "Fetch missing prices" can be run repeatedly and resumes.
- Upload size: one file per request, max 4 MB (Vercel's request limit is ~4.5 MB).
- INR costing uses the exchange rate you type on the Costing page (not fetched live). Customs, GST and
  shipping are not included.
- `exceljs` pulls in transitive dev-style dependencies that `npm audit` flags as moderate (glob). They
  are not used at runtime by this app.

## Layout

```
app/(app)/…        pages: boms, search, report, costing, settings
app/api/…          boms (parse/import/rename/delete), search, report, costing, prices/refresh, export
lib/parseBom.ts    header detection, column mapping, line building (pure, unit-tested)
lib/costing.ts     price-break / MOQ / best-quantity logic (pure, unit-tested)
lib/digikey.ts, lib/mouser.ts   distributor clients
db/schema.sql, scripts/migrate.mjs
```
