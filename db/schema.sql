CREATE TABLE IF NOT EXISTS boms (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  revision    TEXT,
  source_file TEXT,
  build_qty   INTEGER NOT NULL DEFAULT 1,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS boms_name_uq ON boms (lower(name));

CREATE TABLE IF NOT EXISTS bom_lines (
  id           SERIAL PRIMARY KEY,
  bom_id       INTEGER NOT NULL REFERENCES boms(id) ON DELETE CASCADE,
  part_key     TEXT NOT NULL,          -- normalised MPN (or NOMPN:<description>)
  mpn          TEXT,
  internal_pn  TEXT,
  description  TEXT,
  designators  TEXT,
  qty          INTEGER NOT NULL,
  package      TEXT,
  note         TEXT,
  dnp          BOOLEAN NOT NULL DEFAULT FALSE,
  supplied     BOOLEAN NOT NULL DEFAULT FALSE,  -- consigned / customer supplied
  unmatched    BOOLEAN NOT NULL DEFAULT FALSE   -- no manufacturer part number
);
CREATE INDEX IF NOT EXISTS bom_lines_bom_idx ON bom_lines (bom_id);
CREATE INDEX IF NOT EXISTS bom_lines_part_idx ON bom_lines (part_key);

CREATE TABLE IF NOT EXISTS part_cache (
  source      TEXT NOT NULL,           -- 'digikey' | 'mouser'
  part_key    TEXT NOT NULL,
  status      TEXT NOT NULL,           -- 'ok' | 'not_found' | 'error' | 'no_credentials'
  message     TEXT,
  stock       INTEGER,
  moq         INTEGER,
  multiple    INTEGER,
  currency    TEXT,
  price_breaks JSONB,                  -- [{qty:number, price:number}]
  dist_pn     TEXT,
  url         TEXT,
  fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source, part_key)
);

CREATE TABLE IF NOT EXISTS price_boms (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  source_file TEXT,
  currency    TEXT NOT NULL DEFAULT 'USD',
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS price_boms_name_uq ON price_boms (lower(name));

CREATE TABLE IF NOT EXISTS price_bom_items (
  id           SERIAL PRIMARY KEY,
  price_bom_id INTEGER NOT NULL REFERENCES price_boms(id) ON DELETE CASCADE,
  part_key     TEXT NOT NULL,
  raw_mpn      TEXT NOT NULL,
  unit_price   DOUBLE PRECISION NOT NULL,
  UNIQUE (price_bom_id, part_key)
);
CREATE INDEX IF NOT EXISTS price_bom_items_bom_idx ON price_bom_items (price_bom_id);
CREATE INDEX IF NOT EXISTS price_bom_items_part_idx ON price_bom_items (part_key);
