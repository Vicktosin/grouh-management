import { createClient } from "@supabase/supabase-js";
import * as dotenv from "dotenv";
import * as path from "path";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
);

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const db = new PrismaClient({ adapter });

// ── Edit these to match the staff you want to link ───────────────────────────
const STAFF_TO_LINK = [
  { email: "content@grouhacademy.com",     firstName: "Ayo",    lastName: "Edge",   roleKeyword: "content strategist" },
  { email: "support@grouhacademy.com",     firstName: "",       lastName: "",       roleKeyword: "support" },
  { email: "customercare@grouhacademy.com",firstName: "Esther", lastName: "",       roleKeyword: "customer" },
];
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  // Get the company (assumes only one company in DB)
  const company = await db.company.findFirst();
  if (!company) { console.error("❌  No company found in DB"); process.exit(1); }
  console.log(`✔  Company: ${company.name} (${company.id})`);

  // Get all roles for this company
  const roles = await db.role.findMany({ where: { companyId: company.id } });

  // List all Supabase auth users
  const { data: list, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (error) { console.error("❌  Could not list auth users:", error.message); process.exit(1); }

  for (const entry of STAFF_TO_LINK) {
    const authUser = list.users.find(
      (u) => u.email?.toLowerCase() === entry.email.toLowerCase()
    );

    if (!authUser) {
      console.error(`❌  No auth user found for ${entry.email}`);
      continue;
    }

    // Check if StaffMember already exists
    const existing = await db.staffMember.findUnique({ where: { userId: authUser.id } });
    if (existing) {
      console.log(`⚠   Staff profile already exists for ${entry.email} — skipping`);
      continue;
    }

    // Find matching role
    const role = entry.roleKeyword
      ? roles.find((r) => r.title.toLowerCase().includes(entry.roleKeyword.toLowerCase()))
      : null;

    const staff = await db.staffMember.create({
      data: {
        userId: authUser.id,
        companyId: company.id,
        firstName: entry.firstName,
        lastName: entry.lastName,
        email: entry.email,
        roleId: role?.id ?? null,
        status: "active",
      },
    });

    console.log(`✅  Created profile for ${entry.email} → ${staff.id}${role ? ` | Role: ${role.title}` : " | No role matched"}`);
  }

  await db.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
