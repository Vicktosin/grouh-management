/**
 * Grouh Management App — Admin MCP Server
 * Director-level control over the internal staff management platform (tasks, staff, leads, campaigns, etc.)
 * This is NOT the Grouh Academy product — it is the internal operations tool.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PrismaClient } from "../generated/prisma/client";

type Supabase = SupabaseClient;

/**
 * Builds the MCP server with every staff-management tool. Used by the stdio
 * entry (index.ts, for Claude Desktop) and by the HTTP gateway (app/api/mcp,
 * for remote agents such as Meta Muse), so both always offer the same tools.
 */
export function createServer(db: PrismaClient, supabase: Supabase): McpServer {
function today() { return new Date().toISOString().split("T")[0]; }

// Helper: find director
async function getDirector() {
  const director = await db.staffMember.findFirst({
    where: { role: { level: { lte: 1 } } },
    include: { company: true },
  });
  if (!director) throw new Error("Director profile not found in DB.");
  return director;
}

function ok(text: string) {
  return { content: [{ type: "text" as const, text }] };
}
function json(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

const server = new McpServer({ name: "staff-management", version: "2.0.0" });

// ═══════════════════════════════════════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("get_dashboard_summary",
  "High-level overview: staff, leads, today's check-ins, unread notifications, active campaigns.",
  {},
  async () => {
    const [staffCount, activeLeads, todayLogs, notifCount, campaigns, pendingTasks] = await Promise.all([
      db.staffMember.count({ where: { status: "active" } }),
      db.lead.count({ where: { status: { notIn: ["won", "lost"] } } }),
      db.followUpLog.findMany({
        where: { logDate: new Date(today()) },
        include: { staff: { select: { firstName: true, lastName: true, role: { select: { title: true } } } } },
      }),
      db.notification.count({ where: { isRead: false } }),
      db.campaign.findMany({ where: { status: "active" }, select: { name: true, targetCompany: true } }),
      db.task.count({ where: { status: { in: ["pending", "in_progress"] } } }),
    ]);
    return json({
      staff_active: staffCount,
      leads_in_pipeline: activeLeads,
      pending_tasks: pendingTasks,
      unread_notifications: notifCount,
      today_checkins: {
        total: todayLogs.length,
        all_clear: todayLogs.filter((l) => l.isCleared).length,
        has_backlog: todayLogs.filter((l) => !l.isCleared).length,
        detail: todayLogs.map((l) => ({
          name: `${l.staff.firstName} ${l.staff.lastName}`.trim(),
          role: l.staff.role?.title,
          status: l.isCleared ? "All Clear ✅" : "Has Backlog ⚠️",
          notes: l.notes,
        })),
      },
      active_campaigns: campaigns.map((c) => `${c.name} (${c.targetCompany})`),
    });
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// STAFF
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_staff",
  "List staff members with roles, email, status.",
  { status: z.enum(["active", "inactive", "all"]).optional().default("active") },
  async ({ status }) => {
    const staff = await db.staffMember.findMany({
      where: status === "all" ? {} : { status },
      include: { role: true, company: { select: { name: true } } },
      orderBy: { firstName: "asc" },
    });
    return json(staff.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`.trim() || "(no name set)",
      email: s.email,
      phone: s.phone,
      role: s.role?.title ?? "No role",
      level: s.role?.level,
      company: s.company?.name,
      status: s.status,
    })));
  }
);

server.tool("get_staff_profile",
  "Full details on a staff member by name or email.",
  { query: z.string() },
  async ({ query }) => {
    const s = await db.staffMember.findFirst({
      where: {
        OR: [
          { email: { contains: query, mode: "insensitive" } },
          { firstName: { contains: query, mode: "insensitive" } },
          { lastName: { contains: query, mode: "insensitive" } },
        ],
      },
      include: { role: true, company: true },
    });
    if (!s) return ok(`No staff found matching "${query}"`);
    return json({ id: s.id, name: `${s.firstName} ${s.lastName}`.trim(), email: s.email, phone: s.phone, role: s.role?.title, level: s.role?.level, company: s.company?.name, status: s.status });
  }
);

server.tool("add_staff_member",
  "Create a new staff member (auth account + profile). Match role by partial title keyword.",
  {
    email: z.string().email(),
    password: z.string().min(8),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phone: z.string().optional(),
    roleTitle: z.string().optional().describe("Partial role title, e.g. 'content', 'support'"),
  },
  async ({ email, password, firstName, lastName, phone, roleTitle }) => {
    const company = await db.company.findFirst();
    if (!company) return ok("No company found.");
    const role = roleTitle ? await db.role.findFirst({ where: { title: { contains: roleTitle, mode: "insensitive" } } }) : null;

    const { data: authData, error: authError } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
    let userId: string;
    if (authError) {
      const isExisting = ["already", "registered", "exists"].some((w) => authError.message.toLowerCase().includes(w));
      if (!isExisting) return ok(`Auth error: ${authError.message}`);
      const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
      const existing = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (!existing) return ok("Auth user not found.");
      if (await db.staffMember.findUnique({ where: { userId: existing.id } })) return ok(`Profile already exists for ${email}`);
      userId = existing.id;
    } else {
      userId = authData.user.id;
    }

    const staff = await db.staffMember.create({
      data: { userId, companyId: company.id, firstName: firstName ?? "", lastName: lastName ?? "", email, phone: phone ?? null, roleId: role?.id ?? null, status: "active" },
    });
    return ok(`✅ Created ${email} → id: ${staff.id}${role ? ` | Role: ${role.title}` : ""}`);
  }
);

server.tool("update_staff",
  "Update a staff member's name, phone, role, or status.",
  {
    email: z.string().describe("Staff email to identify them"),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phone: z.string().optional(),
    roleTitle: z.string().optional().describe("Partial role title to match"),
    status: z.enum(["active", "inactive"]).optional(),
  },
  async ({ email, firstName, lastName, phone, roleTitle, status }) => {
    const s = await db.staffMember.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
    if (!s) return ok(`No staff found with email ${email}`);
    const role = roleTitle ? await db.role.findFirst({ where: { title: { contains: roleTitle, mode: "insensitive" } } }) : undefined;
    await db.staffMember.update({
      where: { id: s.id },
      data: {
        ...(firstName !== undefined && { firstName }),
        ...(lastName !== undefined && { lastName }),
        ...(phone !== undefined && { phone }),
        ...(status !== undefined && { status }),
        ...(role && { roleId: role.id }),
      },
    });
    return ok(`✅ Updated ${email}`);
  }
);

server.tool("list_roles",
  "List all roles with their level and company.",
  {},
  async () => {
    const roles = await db.role.findMany({ orderBy: { level: "asc" }, include: { company: { select: { name: true } } } });
    return json(roles.map((r) => ({ id: r.id, title: r.title, level: r.level, company: r.company?.name })));
  }
);

server.tool("create_role",
  "Create a new role in the company.",
  {
    title: z.string(),
    level: z.number().int().min(1).describe("1=director, 2=manager, 3+=staff"),
    description: z.string().optional(),
  },
  async ({ title, level, description }) => {
    const company = await db.company.findFirst();
    if (!company) return ok("No company found.");
    const role = await db.role.create({ data: { companyId: company.id, title, level, description } });
    return ok(`✅ Role created: "${title}" (level ${level}) → id: ${role.id}`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// TASKS
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_tasks",
  "List tasks with status, assignee, and due date.",
  {
    status: z.enum(["pending", "in_progress", "done", "cancelled", "all"]).optional().default("all"),
    assigneeEmail: z.string().optional().describe("Filter by assignee email"),
    limit: z.number().min(1).max(100).default(25),
  },
  async ({ status, assigneeEmail, limit }) => {
    const assignee = assigneeEmail
      ? await db.staffMember.findFirst({ where: { email: { contains: assigneeEmail, mode: "insensitive" } } })
      : null;
    const tasks = await db.task.findMany({
      where: {
        ...(status !== "all" && { status }),
        ...(assignee && { assigneeId: assignee.id }),
      },
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        assignee: { select: { firstName: true, lastName: true } },
        creator: { select: { firstName: true, lastName: true } },
      },
    });
    return json(tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      assignee: `${t.assignee.firstName} ${t.assignee.lastName}`.trim(),
      creator: `${t.creator.firstName} ${t.creator.lastName}`.trim(),
      dueDate: t.dueDate?.toISOString().split("T")[0] ?? "No due date",
      created: t.createdAt.toISOString().split("T")[0],
    })));
  }
);

server.tool("create_task",
  "Create a new task and assign it to a staff member.",
  {
    title: z.string(),
    description: z.string().optional(),
    assigneeEmail: z.string().describe("Email of the staff member to assign to"),
    dueDate: z.string().optional().describe("ISO date e.g. 2025-09-15"),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
  },
  async ({ title, description, assigneeEmail, dueDate, priority }) => {
    const director = await getDirector();
    const assignee = await db.staffMember.findFirst({ where: { email: { contains: assigneeEmail, mode: "insensitive" } } });
    if (!assignee) return ok(`No staff found with email matching "${assigneeEmail}"`);

    const task = await db.task.create({
      data: {
        companyId: director.companyId,
        title,
        description,
        assigneeId: assignee.id,
        creatorId: director.id,
        dueDate: dueDate ? new Date(dueDate) : null,
        priority,
        status: "pending",
      },
    });

    // Notify the assignee
    await db.notification.create({
      data: {
        staffId: assignee.id,
        companyId: director.companyId,
        title: "New Task Assigned",
        message: `📋 You have been assigned: "${title}"${dueDate ? ` · Due ${dueDate}` : ""}`,
        type: "task_assigned",
        urgency: priority === "high" ? "high" : "normal",
        relatedId: task.id,
      },
    });

    return ok(`✅ Task created: "${title}" → assigned to ${assignee.firstName} ${assignee.lastName} | id: ${task.id}`);
  }
);

server.tool("update_task",
  "Update a task's status, priority, description, or due date.",
  {
    taskId: z.string(),
    status: z.enum(["pending", "in_progress", "done", "cancelled"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    description: z.string().optional(),
    dueDate: z.string().optional().describe("ISO date e.g. 2025-09-15"),
  },
  async ({ taskId, status, priority, description, dueDate }) => {
    const task = await db.task.update({
      where: { id: taskId },
      data: {
        ...(status && { status }),
        ...(priority && { priority }),
        ...(description !== undefined && { description }),
        ...(dueDate !== undefined && { dueDate: new Date(dueDate) }),
      },
    });
    return ok(`✅ Task "${task.title}" updated`);
  }
);

server.tool("delete_task",
  "Delete a task by ID.",
  { taskId: z.string() },
  async ({ taskId }) => {
    const task = await db.task.delete({ where: { id: taskId } });
    return ok(`✅ Task "${task.title}" deleted`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// BANNERS
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_banners",
  "List all banners in the system.",
  { activeOnly: z.boolean().default(false) },
  async ({ activeOnly }) => {
    const banners = await db.banner.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: { createdAt: "desc" },
    });
    return json(banners.map((b) => ({
      id: b.id,
      title: b.title,
      imageUrl: b.imageUrl,
      linkUrl: b.linkUrl,
      targetPage: b.targetPage,
      isActive: b.isActive,
      startDate: b.startDate?.toISOString().split("T")[0],
      endDate: b.endDate?.toISOString().split("T")[0],
    })));
  }
);

server.tool("add_banner",
  "Add a new banner with an image URL. Provide a public image link (Google Drive, Supabase Storage, etc.).",
  {
    title: z.string().describe("Banner title / label"),
    imageUrl: z.string().url().describe("Public URL of the banner image"),
    linkUrl: z.string().url().optional().describe("Optional click-through URL"),
    targetPage: z.string().default("all").describe("Where to show: all, dashboard, marketing, crm, etc."),
    startDate: z.string().optional().describe("ISO date e.g. 2025-09-01"),
    endDate: z.string().optional().describe("ISO date e.g. 2025-09-30"),
  },
  async ({ title, imageUrl, linkUrl, targetPage, startDate, endDate }) => {
    const director = await getDirector();
    const banner = await db.banner.create({
      data: {
        companyId: director.companyId,
        title,
        imageUrl,
        linkUrl: linkUrl ?? null,
        targetPage,
        isActive: true,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
        createdById: director.id,
      },
    });
    return ok(`✅ Banner "${title}" added → id: ${banner.id}`);
  }
);

server.tool("update_banner",
  "Activate, deactivate, or edit a banner.",
  {
    bannerId: z.string(),
    isActive: z.boolean().optional(),
    title: z.string().optional(),
    imageUrl: z.string().url().optional(),
    linkUrl: z.string().url().optional(),
    targetPage: z.string().optional(),
  },
  async ({ bannerId, isActive, title, imageUrl, linkUrl, targetPage }) => {
    const banner = await db.banner.update({
      where: { id: bannerId },
      data: {
        ...(isActive !== undefined && { isActive }),
        ...(title && { title }),
        ...(imageUrl && { imageUrl }),
        ...(linkUrl !== undefined && { linkUrl }),
        ...(targetPage && { targetPage }),
      },
    });
    return ok(`✅ Banner "${banner.title}" updated`);
  }
);

server.tool("delete_banner",
  "Delete a banner by ID.",
  { bannerId: z.string() },
  async ({ bannerId }) => {
    const banner = await db.banner.delete({ where: { id: bannerId } });
    return ok(`✅ Banner "${banner.title}" deleted`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// RESOURCES (Drive Files)
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_resources",
  "List uploaded resources/files stored in the drive.",
  {
    folderId: z.string().optional().describe("Filter by folder ID"),
    fileType: z.string().optional().describe("doc, sheet, slide, video, image, pdf, file"),
    limit: z.number().default(30),
  },
  async ({ folderId, fileType, limit }) => {
    const files = await db.driveFile.findMany({
      where: {
        ...(folderId && { folderId }),
        ...(fileType && { fileType }),
      },
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        folder: { select: { name: true } },
        uploadedBy: { select: { firstName: true, lastName: true } },
      },
    });
    return json(files.map((f) => ({
      id: f.id,
      title: f.title,
      description: f.description,
      type: f.fileType,
      folder: f.folder?.name ?? "Root",
      driveUrl: f.driveUrl,
      uploadedBy: `${f.uploadedBy.firstName} ${f.uploadedBy.lastName}`.trim(),
      created: f.createdAt.toISOString().split("T")[0],
    })));
  }
);

server.tool("list_folders",
  "List all drive folders.",
  {},
  async () => {
    const folders = await db.driveFolder.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { files: true } },
        createdBy: { select: { firstName: true, lastName: true } },
      },
    });
    return json(folders.map((f) => ({
      id: f.id,
      name: f.name,
      color: f.color,
      fileCount: f._count.files,
      createdBy: `${f.createdBy.firstName} ${f.createdBy.lastName}`.trim(),
    })));
  }
);

server.tool("add_resource",
  "Add a resource/file link to the drive. Provide the Google Drive or public URL.",
  {
    title: z.string(),
    driveUrl: z.string().url().describe("Google Drive link or other public URL"),
    fileType: z.enum(["doc", "sheet", "slide", "video", "image", "pdf", "file"]).default("file"),
    description: z.string().optional(),
    folderId: z.string().optional().describe("ID of the folder to place it in (from list_folders)"),
  },
  async ({ title, driveUrl, fileType, description, folderId }) => {
    const director = await getDirector();
    const file = await db.driveFile.create({
      data: {
        companyId: director.companyId,
        title,
        driveUrl,
        fileType,
        description: description ?? null,
        folderId: folderId ?? null,
        uploadedById: director.id,
      },
    });
    return ok(`✅ Resource "${title}" added → id: ${file.id}`);
  }
);

server.tool("create_folder",
  "Create a new drive folder.",
  {
    name: z.string(),
    color: z.string().optional().default("#5fbb46").describe("Hex color e.g. #1c1d52"),
  },
  async ({ name, color }) => {
    const director = await getDirector();
    const folder = await db.driveFolder.create({
      data: { companyId: director.companyId, name, color, createdById: director.id },
    });
    return ok(`✅ Folder "${name}" created → id: ${folder.id}`);
  }
);

server.tool("delete_resource",
  "Delete a resource/file by ID.",
  { fileId: z.string() },
  async ({ fileId }) => {
    const file = await db.driveFile.delete({ where: { id: fileId } });
    return ok(`✅ Resource "${file.title}" deleted`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// KPIs
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_kpis",
  "List all KPI definitions in the system.",
  {},
  async () => {
    const kpis = await db.kPI.findMany({
      include: { role: { select: { title: true } } },
    });
    return json(kpis.map((k) => ({
      id: k.id,
      name: k.name,
      description: k.description,
      role: k.role.title,
      period: k.measurementPeriod,
      target: k.targetValue,
      unit: k.unit,
    })));
  }
);

server.tool("get_kpi_reports",
  "Get KPI report submissions for a staff member or all staff.",
  {
    staffEmail: z.string().optional().describe("Filter by staff email"),
    limit: z.number().default(20),
  },
  async ({ staffEmail, limit }) => {
    const staffMember = staffEmail
      ? await db.staffMember.findFirst({ where: { email: { contains: staffEmail, mode: "insensitive" } } })
      : null;
    const reports = await db.kPIReport.findMany({
      where: staffMember ? { staffId: staffMember.id } : {},
      take: limit,
      orderBy: { submittedAt: "desc" },
      include: {
        staff: { select: { firstName: true, lastName: true } },
        kpi: { select: { name: true, unit: true, targetValue: true } },
      },
    });
    return json(reports.map((r) => ({
      id: r.id,
      staff: `${r.staff.firstName} ${r.staff.lastName}`.trim(),
      kpi: r.kpi.name,
      value: r.value,
      target: r.kpi.targetValue,
      unit: r.kpi.unit,
      period: `${r.periodStart.toISOString().split("T")[0]} → ${r.periodEnd.toISOString().split("T")[0]}`,
      notes: r.notes,
      submitted: r.submittedAt.toISOString().split("T")[0],
    })));
  }
);

server.tool("log_kpi_report",
  "Log a KPI value for a staff member.",
  {
    kpiId: z.string().describe("KPI id from list_kpis"),
    staffEmail: z.string(),
    value: z.number(),
    periodStart: z.string().describe("ISO date e.g. 2025-09-01"),
    periodEnd: z.string().describe("ISO date e.g. 2025-09-30"),
    notes: z.string().optional(),
  },
  async ({ kpiId, staffEmail, value, periodStart, periodEnd, notes }) => {
    const staff = await db.staffMember.findFirst({ where: { email: { contains: staffEmail, mode: "insensitive" } } });
    if (!staff) return ok(`No staff found with email "${staffEmail}"`);
    const report = await db.kPIReport.create({
      data: { staffId: staff.id, kpiId, value, periodStart: new Date(periodStart), periodEnd: new Date(periodEnd), notes },
    });
    return ok(`✅ KPI logged for ${staff.firstName} ${staff.lastName} → id: ${report.id}`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// CONTENT CALENDAR
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_content_calendar",
  "View scheduled content slots.",
  {
    startDate: z.string().optional().describe("ISO date e.g. 2025-09-01"),
    endDate: z.string().optional().describe("ISO date e.g. 2025-09-30"),
    platform: z.string().optional(),
    status: z.enum(["empty", "draft", "ready", "all"]).default("all"),
  },
  async ({ startDate, endDate, platform, status }) => {
    const slots = await db.contentSlot.findMany({
      where: {
        ...(startDate && { date: { gte: new Date(startDate) } }),
        ...(endDate && { date: { lte: new Date(endDate) } }),
        ...(platform && { platform: { contains: platform, mode: "insensitive" } }),
        ...(status !== "all" && { status }),
      },
      orderBy: { date: "asc" },
      include: { calendar: { select: { name: true } } },
    });
    return json(slots.map((s) => ({
      id: s.id,
      date: s.date.toISOString().split("T")[0],
      title: s.title,
      platform: s.platform,
      contentType: s.contentType,
      status: s.status,
      notes: s.notes,
      driveUrl: s.driveUrl,
      calendar: s.calendar?.name,
    })));
  }
);

server.tool("add_content_slot",
  "Schedule a content slot in the calendar.",
  {
    date: z.string().describe("ISO date e.g. 2025-09-15"),
    title: z.string().optional(),
    platform: z.string().optional().describe("instagram, tiktok, facebook, linkedin, etc."),
    contentType: z.enum(["copy", "image", "video", "reel"]).optional(),
    driveUrl: z.string().url().optional().describe("Link to the content asset"),
    notes: z.string().optional(),
    status: z.enum(["empty", "draft", "ready"]).default("draft"),
  },
  async ({ date, title, platform, contentType, driveUrl, notes, status }) => {
    const director = await getDirector();
    let calendar = await db.contentCalendar.findFirst({ where: { companyId: director.companyId } });
    if (!calendar) {
      calendar = await db.contentCalendar.create({
        data: { companyId: director.companyId, name: "Main Calendar" },
      });
    }
    const slot = await db.contentSlot.create({
      data: {
        calendarId: calendar.id,
        date: new Date(date),
        title: title ?? null,
        platform: platform ?? null,
        contentType: contentType ?? null,
        driveUrl: driveUrl ?? null,
        notes: notes ?? null,
        status,
      },
    });
    return ok(`✅ Content slot added for ${date}${platform ? ` on ${platform}` : ""} → id: ${slot.id}`);
  }
);

server.tool("update_content_slot",
  "Update a content slot's status, title, or drive URL.",
  {
    slotId: z.string(),
    status: z.enum(["empty", "draft", "ready"]).optional(),
    title: z.string().optional(),
    driveUrl: z.string().url().optional(),
    notes: z.string().optional(),
  },
  async ({ slotId, status, title, driveUrl, notes }) => {
    await db.contentSlot.update({
      where: { id: slotId },
      data: {
        ...(status && { status }),
        ...(title !== undefined && { title }),
        ...(driveUrl !== undefined && { driveUrl }),
        ...(notes !== undefined && { notes }),
      },
    });
    return ok(`✅ Content slot updated`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// LEADS / CRM
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_leads",
  "View leads pipeline with status, source, and assigned agent.",
  {
    status: z.enum(["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost", "all"]).default("all"),
    limit: z.number().default(25),
  },
  async ({ status, limit }) => {
    const leads = await db.lead.findMany({
      where: status === "all" ? {} : { status },
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        assignee: { select: { firstName: true, lastName: true } },
        company: { select: { name: true } },
      },
    });
    return json(leads.map((l) => ({
      id: l.id,
      name: l.name,
      email: l.email,
      phone: l.phone,
      status: l.status,
      source: l.source,
      company: l.company?.name,
      assigned_to: `${l.assignee.firstName} ${l.assignee.lastName}`.trim(),
      notes: l.notes,
      created: l.createdAt.toISOString().split("T")[0],
    })));
  }
);

server.tool("add_lead",
  "Add a new lead to the CRM pipeline.",
  {
    name: z.string().optional(),
    email: z.string().email().optional(),
    phone: z.string().optional(),
    source: z.string().optional().describe("e.g. instagram, referral, website"),
    assigneeEmail: z.string().describe("Email of the staff member to assign this lead to"),
    notes: z.string().optional(),
  },
  async ({ name, email, phone, source, assigneeEmail, notes }) => {
    const director = await getDirector();
    const assignee = await db.staffMember.findFirst({ where: { email: { contains: assigneeEmail, mode: "insensitive" } } });
    if (!assignee) return ok(`No staff found matching "${assigneeEmail}"`);
    const lead = await db.lead.create({
      data: {
        companyId: director.companyId,
        assigneeId: assignee.id,
        name: name ?? null,
        email: email ?? null,
        phone: phone ?? null,
        source: source ?? null,
        notes: notes ?? null,
        status: "new",
      },
    });
    return ok(`✅ Lead added → assigned to ${assignee.firstName} ${assignee.lastName} | id: ${lead.id}`);
  }
);

server.tool("update_lead_status",
  "Move a lead to a new status in the pipeline.",
  {
    leadId: z.string(),
    status: z.enum(["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost"]),
    notes: z.string().optional(),
  },
  async ({ leadId, status, notes }) => {
    const lead = await db.lead.update({ where: { id: leadId }, data: { status, ...(notes && { notes }) } });
    return ok(`✅ Lead "${lead.name}" → ${status}`);
  }
);

server.tool("log_lead_interaction",
  "Log a call, email, or meeting with a lead.",
  {
    leadId: z.string(),
    type: z.enum(["call", "email", "meeting", "whatsapp", "other"]),
    outcome: z.string().optional().describe("e.g. No answer, Interested, Sent proposal"),
    notes: z.string().optional(),
  },
  async ({ leadId, type, outcome, notes }) => {
    const director = await getDirector();
    const interaction = await db.leadInteraction.create({
      data: { leadId, staffId: director.id, type, outcome, notes },
    });
    return ok(`✅ Interaction logged (${type}) → id: ${interaction.id}`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// COMPANY FEED
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("post_to_feed",
  "Post to the company feed as director. Announcements auto-notify all staff.",
  {
    content: z.string(),
    type: z.enum(["general", "announcement", "event"]).default("general"),
    eventDate: z.string().optional().describe("ISO datetime for events"),
  },
  async ({ content, type, eventDate }) => {
    const director = await getDirector();
    const post = await db.companyPost.create({
      data: { companyId: director.companyId, authorId: director.id, content, type, isPinned: false, eventDate: eventDate ? new Date(eventDate) : null },
    });
    if (type === "announcement") {
      const allStaff = await db.staffMember.findMany({ where: { status: "active" } });
      await db.notification.createMany({
        data: allStaff.map((s) => ({
          staffId: s.id, companyId: director.companyId, title: "New Announcement",
          message: `📢 "${content.slice(0, 100)}${content.length > 100 ? "..." : ""}"`,
          type: "announcement", urgency: "high", relatedId: post.id, isRead: false,
        })),
        skipDuplicates: true,
      });
    }
    return ok(`✅ Posted (${type}) → id: ${post.id}`);
  }
);

server.tool("list_feed_posts",
  "Show recent company feed posts.",
  { limit: z.number().min(1).max(50).default(10) },
  async ({ limit }) => {
    const posts = await db.companyPost.findMany({
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
      take: limit,
      include: { author: { select: { firstName: true, lastName: true } } },
    });
    return json(posts.map((p) => ({
      id: p.id, author: `${p.author.firstName} ${p.author.lastName}`.trim(),
      type: p.type, pinned: p.isPinned,
      content: p.content.slice(0, 200), posted: p.createdAt,
    })));
  }
);

server.tool("pin_post",
  "Pin or unpin a company feed post.",
  { postId: z.string(), pinned: z.boolean() },
  async ({ postId, pinned }) => {
    await db.companyPost.update({ where: { id: postId }, data: { isPinned: pinned } });
    return ok(`✅ Post ${pinned ? "pinned" : "unpinned"}`);
  }
);

server.tool("delete_post",
  "Delete a company feed post.",
  { postId: z.string() },
  async ({ postId }) => {
    await db.companyPost.delete({ where: { id: postId } });
    return ok("✅ Post deleted");
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// NOTIFICATIONS
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_notifications",
  "View system notifications.",
  { unread_only: z.boolean().default(false), limit: z.number().default(15) },
  async ({ unread_only, limit }) => {
    const notifs = await db.notification.findMany({
      where: unread_only ? { isRead: false } : {},
      take: limit, orderBy: { createdAt: "desc" },
      include: { staff: { select: { firstName: true, lastName: true } } },
    });
    return json(notifs.map((n) => ({
      id: n.id,
      for: `${n.staff.firstName} ${n.staff.lastName}`.trim(),
      title: n.title, message: n.message,
      type: n.type, urgency: n.urgency, read: n.isRead, created: n.createdAt,
    })));
  }
);

server.tool("send_notification",
  "Send a custom notification to a specific staff member or all staff.",
  {
    message: z.string(),
    title: z.string().default("Message from Director"),
    recipientEmail: z.string().optional().describe("Specific staff email, or leave blank to send to all"),
    urgency: z.enum(["low", "normal", "high", "critical"]).default("normal"),
  },
  async ({ message, title, recipientEmail, urgency }) => {
    const director = await getDirector();
    let recipients;
    if (recipientEmail) {
      const s = await db.staffMember.findFirst({ where: { email: { contains: recipientEmail, mode: "insensitive" } } });
      if (!s) return ok(`No staff found matching "${recipientEmail}"`);
      recipients = [s];
    } else {
      recipients = await db.staffMember.findMany({ where: { status: "active" } });
    }
    await db.notification.createMany({
      data: recipients.map((s) => ({
        staffId: s.id, companyId: director.companyId,
        title, message, type: "general", urgency, isRead: false,
      })),
      skipDuplicates: true,
    });
    return ok(`✅ Notification sent to ${recipients.length} staff member(s)`);
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// CHECK-INS
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("get_checkins_today",
  "See today's follow-up check-ins and who hasn't submitted.",
  {},
  async () => {
    const todayDate = new Date(today());
    const [logs, allStaff] = await Promise.all([
      db.followUpLog.findMany({
        where: { logDate: todayDate },
        include: { staff: { select: { id: true, firstName: true, lastName: true, email: true, role: { select: { title: true } } } } },
      }),
      db.staffMember.findMany({
        where: { status: "active", role: { level: { gte: 3 } } },
        select: { id: true, firstName: true, lastName: true, email: true, role: { select: { title: true } } },
      }),
    ]);
    const checkedIds = new Set(logs.map((l) => l.staffId));
    return json({
      date: today(),
      checked_in: logs.map((l) => ({
        name: `${l.staff.firstName} ${l.staff.lastName}`.trim() || l.staff.email,
        role: l.staff.role?.title,
        status: l.isCleared ? "All Clear ✅" : "Has Backlog ⚠️",
        notes: l.notes || "(none)",
      })),
      not_checked_in: allStaff.filter((s) => !checkedIds.has(s.id)).map((s) => ({
        name: `${s.firstName} ${s.lastName}`.trim() || s.email,
        role: s.role?.title,
      })),
    });
  }
);

// ═══════════════════════════════════════════════════════════════════════════════
// MARKETING
// ═══════════════════════════════════════════════════════════════════════════════
server.tool("list_campaigns",
  "View marketing campaigns.",
  { status: z.enum(["planning", "active", "paused", "completed", "all"]).default("all") },
  async ({ status }) => {
    const campaigns = await db.campaign.findMany({
      where: status === "all" ? {} : { status },
      orderBy: { createdAt: "desc" },
      include: { channels: { include: { channel: { select: { name: true } } } } },
    });
    return json(campaigns.map((c) => ({
      id: c.id, name: c.name, targetCompany: c.targetCompany,
      status: c.status, budget: c.budget,
      channels: c.channels.map((ch) => ch.channel.name),
    })));
  }
);

server.tool("create_campaign",
  "Create a new marketing campaign.",
  {
    name: z.string(),
    targetCompany: z.enum(["all", "academy", "software"]).default("all"),
    description: z.string().optional(),
    budget: z.number().optional(),
    startDate: z.string().optional().describe("ISO date"),
    endDate: z.string().optional().describe("ISO date"),
  },
  async ({ name, targetCompany, description, budget, startDate, endDate }) => {
    const director = await getDirector();
    const campaign = await db.campaign.create({
      data: {
        companyId: director.companyId, createdById: director.id,
        name, targetCompany, description, budget,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
        status: "planning",
      },
    });
    return ok(`✅ Campaign "${name}" created → id: ${campaign.id}`);
  }
);

server.tool("update_campaign_status",
  "Move a campaign through: planning → active → completed.",
  {
    campaignId: z.string(),
    status: z.enum(["planning", "active", "paused", "completed"]),
  },
  async ({ campaignId, status }) => {
    const c = await db.campaign.update({ where: { id: campaignId }, data: { status } });
    return ok(`✅ Campaign "${c.name}" → ${status}`);
  }
);

server.tool("add_strategy_entry",
  "Add a strategy board entry (research, competitor, positioning, or brief).",
  {
    title: z.string(),
    type: z.enum(["research", "competitor", "positioning", "brief"]),
    body: z.string().describe("Full content of the strategy entry"),
    targetCompany: z.enum(["all", "academy", "software"]).default("all"),
    status: z.enum(["draft", "final"]).default("draft"),
  },
  async ({ title, type, body, targetCompany, status }) => {
    const director = await getDirector();
    const entry = await db.marketingStrategy.create({
      data: { companyId: director.companyId, createdById: director.id, title, type, body, targetCompany, status },
    });
    return ok(`✅ Strategy entry "${title}" (${type}) added → id: ${entry.id}`);
  }
);

  return server;
}
