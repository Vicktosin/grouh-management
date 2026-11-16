import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

async function authenticatedStaff() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  return db.staffMember.findUnique({ where: { userId: user.id }, select: { id: true } });
}

export async function POST(request: Request) {
  const staff = await authenticatedStaff();
  if (!staff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { token } = await request.json();
    if (typeof token !== "string" || token.length < 40 || token.length > 4096) return NextResponse.json({ error: "Invalid FCM token." }, { status: 400 });
    // A token identifies this phone's app install. Whoever is signed in on it
    // now gets its alerts: if someone else signed in before, it moves to
    // this account (they must not keep ringing a phone that isn't theirs).
    await db.fcmDevice.upsert({ where: { token }, create: { staffId: staff.id, token }, update: { staffId: staff.id } });
    return NextResponse.json({ registered: true });
  } catch {
    return NextResponse.json({ error: "Could not register this Android device." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const staff = await authenticatedStaff();
  if (!staff) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { token } = await request.json();
    if (typeof token !== "string") return NextResponse.json({ error: "Invalid FCM token." }, { status: 400 });
    await db.fcmDevice.deleteMany({ where: { staffId: staff.id, token } });
    return NextResponse.json({ registered: false });
  } catch {
    return NextResponse.json({ error: "Could not remove this Android device." }, { status: 500 });
  }
}
