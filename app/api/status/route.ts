import { ok } from "@/lib/api";
import { authEnabled } from "@/lib/auth";
import { digikeyConfigured } from "@/lib/digikey";
import { mouserConfigured } from "@/lib/mouser";

export async function GET() {
  return ok({
    database: !!(process.env.DATABASE_URL || process.env.POSTGRES_URL),
    login: authEnabled(),
    digikey: digikeyConfigured(),
    mouser: mouserConfigured(),
  });
}
