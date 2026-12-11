import { handleMcpRequest } from "@/lib/mcp-gateway";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServer } from "@/mcp-server/tools";

// MCP gateway: the staff-management admin tools (the same ones Claude Desktop
// gets over stdio) for remote agents such as Meta Muse. See lib/mcp-gateway.ts.
export const maxDuration = 60;

function handle(req: Request) {
  return handleMcpRequest(req, () => createServer(db, createAdminClient()));
}

export async function POST(req: Request) {
  return handle(req);
}

export async function GET(req: Request) {
  return handle(req);
}

export async function DELETE(req: Request) {
  return handle(req);
}
