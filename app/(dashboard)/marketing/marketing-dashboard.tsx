"use client";

import { useState } from "react";
import { MarketingNav } from "@/components/marketing/marketing-nav";

// ── Types ──────────────────────────────────────────────────────────────────────
interface KpiTile {
  label: string;
  value: string;
  sub?: string;
  color?: string;
}

interface CampaignSummary {
  id: string;
  name: string;
  targetCompany: string;
  status: string;
  channelCount: number;
  budget: number | null;
  startDate: string | null;
}

interface ChannelStat {
  id: string;
  name: string;
  type: string;
  totalReach: number;
  totalSpend: number;
  totalClicks: number;
  totalImpressions: number;
  totalConversions: number;
}

interface RecentLog {
  id: string;
  campaignName: string;
  channelName: string;
  periodLabel: string;
  reach: number;
  clicks: number;
  spend: number;
  loggedAt: string;
}

interface StrategyCount {
  type: string;
  count: number;
}

interface Props {
  kpis: KpiTile[];
  statusCounts: Record<string, number>;
  activeCampaigns: CampaignSummary[];
  channelStats: ChannelStat[];
  recentLogs: RecentLog[];
  strategyCounts: StrategyCount[];
  isManager: boolean;
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

const STATUS_COLORS: Record<string, string> = {
  planning: "#f0be43",
  active:   "#5fbb46",
  paused:   "#6b7280",
  completed:"#374151",
};

const STRATEGY_COLORS: Record<string, string> = {
  research:    "#3b82f6",
  competitor:  "#ef4444",
  positioning: "#8b5cf6",
  brief:       "#f0be43",
};

// ── KPI Tile ───────────────────────────────────────────────────────────────────
function Tile({ label, value, sub, color }: KpiTile) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-1"
      style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
    >
      <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
        {label}
      </span>
      <span className="text-2xl font-bold" style={{ color: color ?? "var(--text)" }}>
        {value}
      </span>
      {sub && <span className="text-xs" style={{ color: "var(--text-muted)" }}>{sub}</span>}
    </div>
  );
}

// ── Main ───────────────────────────────────────────────────────────────────────
export function MarketingDashboard({
  kpis,
  statusCounts,
  activeCampaigns,
  channelStats,
  recentLogs,
  strategyCounts,
}: Props) {
  const [activeTab, setActiveTab] = useState<"channels" | "logs">("channels");

  const totalCampaigns = Object.values(statusCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <MarketingNav />

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold" style={{ color: "var(--text)" }}>
          Marketing Overview
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Performance snapshot across all campaigns and channels
        </p>
      </div>

      {/* KPI Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {kpis.map((k) => (
          <Tile key={k.label} {...k} />
        ))}
      </div>

      {/* Row 2: Campaign Status + Active Campaigns */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        {/* Campaign Status */}
        <div
          className="rounded-xl p-5"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <h2 className="text-sm font-bold mb-4 uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Campaigns by Status
          </h2>
          <div className="space-y-3">
            {Object.entries(STATUS_COLORS).map(([status, color]) => {
              const count = statusCounts[status] ?? 0;
              const pct = totalCampaigns > 0 ? (count / totalCampaigns) * 100 : 0;
              return (
                <div key={status}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="capitalize font-medium" style={{ color: "var(--text)" }}>{status}</span>
                    <span style={{ color: "var(--text-muted)" }}>{count}</span>
                  </div>
                  <div className="h-2 rounded-full" style={{ background: "var(--border)" }}>
                    <div
                      className="h-2 rounded-full transition-all"
                      style={{ width: `${pct}%`, background: color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Strategy counts */}
          <div className="mt-6 pt-4" style={{ borderTop: "1px solid var(--border)" }}>
            <h3 className="text-xs font-bold uppercase tracking-wide mb-3" style={{ color: "var(--text-muted)" }}>
              Strategy Board
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {strategyCounts.map(({ type, count }) => (
                <div
                  key={type}
                  className="rounded-lg p-3 text-center"
                  style={{ background: STRATEGY_COLORS[type] + "22", border: `1px solid ${STRATEGY_COLORS[type]}44` }}
                >
                  <div className="text-lg font-bold" style={{ color: STRATEGY_COLORS[type] }}>{count}</div>
                  <div className="text-xs capitalize" style={{ color: "var(--text-muted)" }}>{type}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Active Campaigns */}
        <div
          className="md:col-span-2 rounded-xl p-5"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <h2 className="text-sm font-bold mb-4 uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Active Campaigns
          </h2>
          {activeCampaigns.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>No active campaigns</p>
          ) : (
            <div className="space-y-3">
              {activeCampaigns.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-lg px-4 py-3"
                  style={{ background: "var(--bg)", border: "1px solid var(--border)" }}
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm truncate" style={{ color: "var(--text)" }}>{c.name}</div>
                    <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                      {c.targetCompany === "all" ? "Both companies" : c.targetCompany}
                      {c.channelCount > 0 ? ` · ${c.channelCount} channel${c.channelCount > 1 ? "s" : ""}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 ml-3 shrink-0">
                    {c.budget != null && (
                      <span className="text-xs font-semibold" style={{ color: "#5fbb46" }}>
                        ${c.budget.toLocaleString()}
                      </span>
                    )}
                    <span
                      className="text-xs px-2 py-0.5 rounded-full font-semibold"
                      style={{ background: STATUS_COLORS[c.status] + "22", color: STATUS_COLORS[c.status] }}
                    >
                      {c.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Channels / Logs Tabs */}
      <div
        className="rounded-xl p-5"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        {/* Tab toggle */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ background: "var(--bg)", border: "1px solid var(--border)" }}>
            {(["channels", "logs"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setActiveTab(t)}
                className="px-4 py-1.5 rounded-md text-sm font-semibold transition-all"
                style={{
                  background: activeTab === t ? "#c62828" : "transparent",
                  color: activeTab === t ? "white" : "var(--text-muted)",
                }}
              >
                {t === "channels" ? "Channel Leaderboard" : "Recent Logs"}
              </button>
            ))}
          </div>
        </div>

        {/* Channels */}
        {activeTab === "channels" && (
          channelStats.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>No channel performance data yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    <th className="text-left pb-3 pr-4">Channel</th>
                    <th className="text-right pb-3 pr-4">Reach</th>
                    <th className="text-right pb-3 pr-4">Impressions</th>
                    <th className="text-right pb-3 pr-4">Clicks</th>
                    <th className="text-right pb-3 pr-4">CTR</th>
                    <th className="text-right pb-3 pr-4">Conversions</th>
                    <th className="text-right pb-3">Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {channelStats.map((ch) => {
                    const ctr = ch.totalImpressions > 0
                      ? ((ch.totalClicks / ch.totalImpressions) * 100).toFixed(1)
                      : "—";
                    return (
                      <tr key={ch.id} style={{ borderTop: "1px solid var(--border)" }}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold" style={{ color: "var(--text)" }}>{ch.name}</div>
                          <div className="text-xs" style={{ color: "var(--text-muted)" }}>{ch.type}</div>
                        </td>
                        <td className="text-right py-3 pr-4" style={{ color: "var(--text)" }}>{fmt(ch.totalReach)}</td>
                        <td className="text-right py-3 pr-4" style={{ color: "var(--text)" }}>{fmt(ch.totalImpressions)}</td>
                        <td className="text-right py-3 pr-4" style={{ color: "var(--text)" }}>{fmt(ch.totalClicks)}</td>
                        <td className="text-right py-3 pr-4 font-semibold" style={{ color: "#5fbb46" }}>{ctr}{ctr !== "—" ? "%" : ""}</td>
                        <td className="text-right py-3 pr-4" style={{ color: "var(--text)" }}>{fmt(ch.totalConversions)}</td>
                        <td className="text-right py-3 font-semibold" style={{ color: "var(--text)" }}>
                          ${ch.totalSpend.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Recent Logs */}
        {activeTab === "logs" && (
          recentLogs.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>No performance logs yet.</p>
          ) : (
            <div className="space-y-2">
              {recentLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between rounded-lg px-4 py-3"
                  style={{ background: "var(--bg)", border: "1px solid var(--border)" }}
                >
                  <div>
                    <div className="font-semibold text-sm" style={{ color: "var(--text)" }}>
                      {log.campaignName} · <span style={{ color: "var(--text-muted)" }}>{log.channelName}</span>
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                      {log.periodLabel} · {new Date(log.loggedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex gap-4 text-xs font-semibold shrink-0 ml-4">
                    <span style={{ color: "#3b82f6" }}>{fmt(log.reach)} reach</span>
                    <span style={{ color: "#5fbb46" }}>{fmt(log.clicks)} clicks</span>
                    <span style={{ color: "var(--text-muted)" }}>${log.spend.toLocaleString()} spent</span>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
