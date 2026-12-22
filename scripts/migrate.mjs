// Applies db/schema.sql (idempotent). Runs automatically before `next build`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Load .env.local / .env when running by hand (Next.js does this itself for the app).
for (const f of [".env.local", ".env"]) {
  try {
    const here0 = path.dirname(fileURLToPath(import.meta.url));
    const text = fs.readFileSync(path.join(here0, "..", f), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    /* file not present */
  }
}

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.warn("[migrate] DATABASE_URL not set - skipping migration.");
  process.exit(0);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(here, "..", "db", "schema.sql"), "utf8");
const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
  await client.query(sql);
  console.log("[migrate] schema is up to date.");
} catch (e) {
  console.error("[migrate] failed:", e.message);
  process.exit(1);
} finally {
  await client.end().catch(() => {});
}
