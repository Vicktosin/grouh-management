import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { firstName, lastName, email, phone, roleId, companyId, password } = body;

    const supabase = createAdminClient();

    let userId: string;

    // Try to create the auth user
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (authError) {
      // If the user already exists in Supabase Auth, look them up by email
      const alreadyExists =
        authError.message.toLowerCase().includes("already") ||
        authError.message.toLowerCase().includes("exists") ||
        authError.message.toLowerCase().includes("registered");

      if (!alreadyExists) {
        return NextResponse.json({ error: authError.message }, { status: 400 });
      }

      // Find existing auth user by email
      const { data: list, error: listErr } = await supabase.auth.admin.listUsers({ perPage: 1000 });
      if (listErr) return NextResponse.json({ error: listErr.message }, { status: 500 });

      const existing = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (!existing) return NextResponse.json({ error: "Auth user not found" }, { status: 400 });

      // Check if a StaffMember record already exists for this auth user
      const existingStaff = await db.staffMember.findUnique({ where: { userId: existing.id } });
      if (existingStaff) {
        return NextResponse.json({ error: "Staff profile already exists for this email" }, { status: 400 });
      }

      userId = existing.id;
    } else {
      if (!authData.user) return NextResponse.json({ error: "Auth error" }, { status: 400 });
      userId = authData.user.id;
    }

    const staff = await db.staffMember.create({
      data: {
        userId,
        firstName: firstName?.trim() || "",
        lastName: lastName?.trim() || "",
        email,
        phone: phone?.trim() || null,
        roleId: roleId || null,
        companyId,
        status: "active",
      },
    });

    return NextResponse.json(staff);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { id, ...data } = body;

    const staff = await db.staffMember.update({
      where: { id },
      data,
    });

    return NextResponse.json(staff);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
