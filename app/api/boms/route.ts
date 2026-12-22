import { handle, ok } from "@/lib/api";
import { query } from "@/lib/db";

export const GET = handle(async () => {
  const rows = await query(
    `SELECT b.id, b.name, b.revision, b.source_file, b.build_qty, b.imported_at,
            COUNT(l.id)::int AS lines,
            COALESCE(SUM(l.qty),0)::int AS total_qty,
            COUNT(l.id) FILTER (WHERE l.unmatched)::int AS unmatched
       FROM boms b LEFT JOIN bom_lines l ON l.bom_id = b.id
      GROUP BY b.id ORDER BY lower(b.name)`
  );
  return ok({ boms: rows });
});
