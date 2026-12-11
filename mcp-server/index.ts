/**
 * Grouh Management Admin MCP server: stdio entry for Claude Desktop.
 * The tools live in ./tools.ts; the same tools are served over HTTP for remote
 * agents (Meta Muse etc.) at /api/mcp, see app/api/mcp/route.ts.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient } from "@supabase/supabase-js";
import { PrismaPg } from "@prisma/adapter-pg";
import * as dotenv from "dotenv";
import * as path from "path";
import { PrismaClient } from "../generated/prisma/client";
import { createServer } from "./tools";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

async function main() {
  const transport = new StdioServerTransport();
  await createServer(db, supabase).connect(transport);
}

main().catch((err) => {
  console.error("MCP server error:", err);
  process.exit(1);
});
