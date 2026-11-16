import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/lib/db";
import { DISARMED_ALARM, armAlarm, deliverTaskAlarm } from "@/lib/task-alarm";

// Tasks. Every mutation authenticates the user, uses their own staff record
// for creator and company (never IDs from the request), keeps assignees in
// the same company, and lets only managers (role level <= 2) assign others
// or edit task details. Urgent alarms: immediate (sent now, retried by the
// scheduler if no device got it) or scheduled (alarmAt; see lib/task-alarm).

async function getStaffContext() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, staff: null };
  const staff = await db.staffMember.findUnique({ where: { userId: user.id }, include: { role: { select: { level: true } } } });
  return { user, staff };
}

const taskInclude = {
  creator: { select: { id: true, firstName: true, lastName: true } },
  assignee: { select: { id: true, firstName: true, lastName: true } },
} as const;

const PRIORITIES = ["low", "medium", "high"];
const STATUSES = ["pending", "in_progress", "review", "completed"];

function serializeTask<T extends { dueDate: Date | null; alarmAt: Date | null; alarmSentAt: Date | null; alarmFailedAt: Date | null; createdAt: Date; updatedAt: Date }>(task: T) {
  return {
    ...task,
    dueDate: task.dueDate?.toISOString() ?? null,
    alarmAt: task.alarmAt?.toISOString() ?? null,
    alarmSentAt: task.alarmSentAt?.toISOString() ?? null,
    alarmFailedAt: task.alarmFailedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

/** undefined → not given; null → cleared; Date → set; "invalid" → bad input. */
function parseDate(value: unknown): Date | null | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number") return "invalid";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "invalid" : date;
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Sends an immediate alarm now; the scheduler retries if it doesn't land. */
async function sendNowIfDue(taskId: string, alarmAt: Date | null) {
  if (alarmAt && alarmAt.getTime() > Date.now()) return;
  await deliverTaskAlarm(taskId).catch((error) => console.error("Immediate alarm failed; the scheduler will retry:", error));
}

export async function GET(req: NextRequest) {
  try {
    const { user, staff } = await getStaffContext();
    if (!user) return bad("Unauthorized", 401);
    if (!staff) return NextResponse.json({ tasks: [] });

    const view = req.nextUrl.searchParams.get("view") ?? "mine";
    const isManager = (staff.role?.level ?? 3) <= 2;
    const where = view === "all" && isManager
      ? { companyId: staff.companyId, status: { not: "completed" } }
      : { assigneeId: staff.id, status: { not: "completed" } };
    const tasks = await db.task.findMany({ where, include: taskInclude, orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }] });
    return NextResponse.json({ tasks: tasks.map(serializeTask) });
  } catch {
    return bad("Server error", 500);
  }
}

export async function POST(req: Request) {
  try {
    const { user, staff } = await getStaffContext();
    if (!user) return bad("Unauthorized", 401);
    if (!staff) return bad("Staff profile not found", 403);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return bad("Invalid request.");
    const { title, description, assigneeId, priority = "medium", dueDate, urgentAlert = false, alarmAt } = body;
    if (typeof title !== "string" || !title.trim() || title.length > 500 || typeof assigneeId !== "string") {
      return bad("A task title (up to 500 characters) and assignee are required.");
    }
    if (!PRIORITIES.includes(priority)) return bad("Invalid priority.");
    if (description !== undefined && description !== null && typeof description !== "string") return bad("Invalid description.");
    const due = parseDate(dueDate);
    const alarm = parseDate(alarmAt);
    if (due === "invalid") return bad("Invalid due date.");
    if (alarm === "invalid") return bad("Invalid alarm time.");
    const urgent = urgentAlert === true;

    const isManager = (staff.role?.level ?? 3) <= 2;
    if (assigneeId !== staff.id && !isManager) return bad("Only managers can assign tasks to other staff.", 403);
    const assignee = await db.staffMember.findFirst({ where: { id: assigneeId, companyId: staff.companyId, status: "active" } });
    if (!assignee) return bad("Assignee is not an active member of your company.");

    const task = await db.task.create({
      data: {
        title: title.trim(),
        description: typeof description === "string" && description.trim() ? description.trim() : null,
        assigneeId,
        creatorId: staff.id,
        companyId: staff.companyId,
        priority,
        dueDate: due ?? null,
        status: "pending",
        urgentAlert: urgent,
        ...(urgent ? armAlarm(alarm ?? null) : DISARMED_ALARM),
      },
      include: taskInclude,
    });

    if (urgent) {
      // The alarm itself creates the in-app incoming-task alert.
      await sendNowIfDue(task.id, alarm ?? null);
    } else if (assigneeId !== staff.id) {
      const name = `${staff.firstName} ${staff.lastName}`;
      await db.notification.create({ data: {
        staffId: assigneeId, companyId: staff.companyId, type: "task_assigned",
        urgency: priority === "high" ? "high" : "normal", title: "New Task Assigned",
        message: `${name} assigned you "${title.trim()}"${due ? ` — due ${due.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}.`,
        relatedId: task.id,
      } });
    }
    const fresh = await db.task.findUnique({ where: { id: task.id }, include: taskInclude });
    return NextResponse.json(serializeTask(fresh ?? task));
  } catch {
    return bad("Could not create task.", 500);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, staff } = await getStaffContext();
    if (!user) return bad("Unauthorized", 401);
    if (!staff) return bad("Staff profile not found", 403);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return bad("Invalid request.");
    const { id, status, dueDate, title, description, priority, urgentAlert, alarmAt } = body;
    if (typeof id !== "string") return bad("Task ID is required.");
    const existing = await db.task.findFirst({ where: { id, companyId: staff.companyId } });
    if (!existing) return bad("Task not found.", 404);
    const isManager = (staff.role?.level ?? 3) <= 2;
    if (!isManager && existing.assigneeId !== staff.id) return bad("You cannot update this task.", 403);
    if (!isManager && [title, description, priority, dueDate, urgentAlert, alarmAt].some((value) => value !== undefined)) {
      return bad("Only managers can edit task details.", 403);
    }

    const data: Record<string, unknown> = {};
    if (status !== undefined) {
      if (!STATUSES.includes(status)) return bad("Invalid task status.");
      data.status = status;
    }
    const due = parseDate(dueDate);
    if (due === "invalid") return bad("Invalid due date.");
    if (due !== undefined) data.dueDate = due;
    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim() || title.length > 500) return bad("Invalid title.");
      data.title = title.trim();
    }
    if (description !== undefined) {
      if (description !== null && typeof description !== "string") return bad("Invalid description.");
      data.description = typeof description === "string" && description.trim() ? description.trim() : null;
    }
    if (priority !== undefined) {
      if (!PRIORITIES.includes(priority)) return bad("Invalid priority.");
      data.priority = priority;
    }
    const alarm = parseDate(alarmAt);
    if (alarm === "invalid") return bad("Invalid alarm time.");
    if (urgentAlert !== undefined && typeof urgentAlert !== "boolean") return bad("Invalid urgent setting.");
    const urgent = urgentAlert ?? existing.urgentAlert;
    let rearmed = false;
    if (urgentAlert === false) Object.assign(data, { urgentAlert: false }, DISARMED_ALARM);
    else if (urgentAlert === true || (alarm !== undefined && urgent)) {
      // (Re)arm: a new alarm time, or now when none is given.
      Object.assign(data, { urgentAlert: true }, armAlarm(alarm ?? null));
      rearmed = true;
    }

    const task = await db.task.update({ where: { id }, data, include: taskInclude });
    if (rearmed) {
      await sendNowIfDue(task.id, task.alarmAt);
      const fresh = await db.task.findUnique({ where: { id }, include: taskInclude });
      return NextResponse.json(serializeTask(fresh ?? task));
    }
    return NextResponse.json(serializeTask(task));
  } catch {
    return bad("Could not update task.", 500);
  }
}
