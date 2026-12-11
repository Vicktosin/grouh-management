import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/lib/db";
import { MarketingDashboard } from "./marketing-dashboard";

export default async function MarketingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const staff = await db.staffMember.findUnique({
    where: { userId: user.id },
    include: { role: { select: { level: true, title: true } } },
  });
  if (!staff) redirect("/login");

  const isManager  = (staff.role?.level ?? 3) <= 2;
  const isMarketer = staff.role?.title?.toLowerCase().includes("market") ?? false;
  if (!isManager && !isMarketer) redirect("/dashboard");

  const companyId = staff.companyId;

  const [campaigns, performance, strategies] = await Promise.all([
    db.campaign.findMany({
      where: { companyId },
      include: { channels: true },
      orderBy: { createdAt: "desc" },
    }),
    db.channelPerformance.findMany({
      where: { companyId },
      include: {
        campaign: { select: { name: true } },
        channel: { select: { id: true, name: true, type: true } },
      },
      orderBy: { loggedAt: "desc" },
    }),
    db.marketingStrategy.groupBy({
      by: ["type"],
      where: { companyId },
      _count: { id: true },
    }),
  ]);

  // Campaign status counts
  const statusCounts: Record<string, number> = {};
  for (const c of campaigns) {
    statusCounts[c.status] = (statusCounts[c.status] ?? 0) + 1;
  }

  // Active campaigns list
  const activeCampaigns = campaigns
    .filter((c) => c.status === "active")
    .map((c) => ({
      id: c.id,
      name: c.name,
      targetCompany: c.targetCompany,
      status: c.status,
      channelCount: c.channels.length,
      budget: c.budget,
      startDate: c.startDate?.toISOString() ?? null,
    }));

  // Aggregate channel stats
  const channelMap: Record<string, {
    id: string; name: string; type: string;
    totalReach: number; totalSpend: number;
    totalClicks: number; totalImpressions: number; totalConversions: number;
  }> = {};
  for (const p of performance) {
    const key = p.channelId;
    if (!channelMap[key]) {
      channelMap[key] = {
        id: p.channel.id,
        name: p.channel.name,
        type: p.channel.type,
        totalReach: 0, totalSpend: 0,
        totalClicks: 0, totalImpressions: 0, totalConversions: 0,
      };
    }
    channelMap[key].totalReach        += p.reach;
    channelMap[key].totalSpend        += p.spend;
    channelMap[key].totalClicks       += p.clicks;
    channelMap[key].totalImpressions  += p.impressions;
    channelMap[key].totalConversions  += p.conversions;
  }
  const channelStats = Object.values(channelMap).sort((a, b) => b.totalReach - a.totalReach);

  // Global KPIs
  const totalReach       = performance.reduce((s, p) => s + p.reach, 0);
  const totalSpend       = performance.reduce((s, p) => s + p.spend, 0);
  const totalImpressions = performance.reduce((s, p) => s + p.impressions, 0);
  const totalClicks      = performance.reduce((s, p) => s + p.clicks, 0);
  const totalConversions = performance.reduce((s, p) => s + p.conversions, 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0.00";
  const cvr = totalClicks > 0 ? ((totalConversions / totalClicks) * 100).toFixed(2) : "0.00";

  function fmtBig(n: number) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return n.toLocaleString();
  }

  const kpis = [
    { label: "Total Reach", value: fmtBig(totalReach), sub: "across all channels", color: "#3b82f6" },
    { label: "Total Spend", value: `$${totalSpend.toLocaleString()}`, sub: "all campaigns" },
    { label: "Avg CTR", value: `${ctr}%`, sub: "clicks / impressions", color: "#5fbb46" },
    { label: "Avg CVR", value: `${cvr}%`, sub: "conversions / clicks", color: "#f0be43" },
  ];

  // Recent logs (20 most recent)
  const recentLogs = performance.slice(0, 20).map((p) => ({
    id: p.id,
    campaignName: p.campaign.name,
    channelName: p.channel.name,
    periodLabel: p.periodLabel,
    reach: p.reach,
    clicks: p.clicks,
    spend: p.spend,
    loggedAt: p.loggedAt.toISOString(),
  }));

  const strategyCounts = strategies.map((s) => ({ type: s.type, count: s._count.id }));

  return (
    <MarketingDashboard
      kpis={kpis}
      statusCounts={statusCounts}
      activeCampaigns={activeCampaigns}
      channelStats={channelStats}
      recentLogs={recentLogs}
      strategyCounts={strategyCounts}
      isManager={isManager}
    />
  );
}
