"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";

import type { AdminReportPeriod, AdminReportType, ReportAgent } from "@/lib/admin-api";
import { downloadAdminReportExcel, downloadAgentPerformanceExcel, fetchReportAgents } from "@/lib/admin-api";
import { useAdminUser, useIsSuperAdmin } from "@/components/admin/AdminUserContext";
import { isAdsReportAdmin } from "@/lib/staff-menu-access";
import { useAdminPageHeader } from "@/components/admin/useAdminPageHeader";

const card: React.CSSProperties = {
  background: "#fff",
  borderRadius: "12px",
  border: "1px solid #e8e2d9",
  boxShadow: "0 4px 20px rgba(28,53,42,0.08)",
  padding: "20px 24px",
  borderLeft: "3px solid rgba(185,138,62,0.2)"
};

const PERIODS: Array<{ id: AdminReportPeriod; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
  { id: "financial_year", label: "Financial year" },
  { id: "custom", label: "Custom range" }
];

const PERIOD_ICONS: Record<string, string> = {
  daily: "📅",
  weekly: "📆",
  monthly: "🗓️",
  financial_year: "📋",
  custom: "🗓️"
};

const REPORT_ICONS: Record<string, string> = {
  sales: "💰",
  products: "📦",
  customers: "👥",
  vendors: "🏪",
  razorpay: "💳",
  paypal: "🌐",
  stripe: "⚡",
  gateways: "🔗",
  attribution: "📣"
};

const REPORTS: Array<{
  type: AdminReportType;
  title: string;
  blurb: string;
  superAdminOnly?: boolean;
}> = [
  {
    type: "sales",
    title: "Sales",
    blurb: "Paid orders with totals, coupons, and gateway IDs."
  },
  {
    type: "products",
    title: "Products",
    blurb: "Units sold and revenue by SKU in the selected period."
  },
  {
    type: "attribution",
    title: "Marketing Attribution",
    blurb:
      "Paid order line items with product name, variant, SKU, date, time, and marketing attributes from the order MA card."
  },
  {
    type: "customers",
    title: "Customers",
    blurb: "Customer accounts with period and lifetime order totals.",
    superAdminOnly: true
  },
  {
    type: "vendors",
    title: "Vendor / warehouse",
    blurb: "Pickup locations with units dispatched and revenue."
  },
  {
    type: "razorpay",
    title: "Razorpay revenue",
    blurb: "Captured Razorpay payments from our Payment records."
  },
  {
    type: "paypal",
    title: "PayPal revenue",
    blurb: "Captured PayPal payments from our Payment records."
  },
  {
    type: "stripe",
    title: "Stripe revenue",
    blurb: "Captured Stripe payments from our Payment records."
  },
  {
    type: "gateways",
    title: "All gateways",
    blurb: "Combined Razorpay + PayPal + Stripe payment ledger."
  }
];

export default function AdminReportsPage() {
  const isSuper = useIsSuperAdmin();
  const adsOnly = isAdsReportAdmin(useAdminUser()?.email);
  const reports = adsOnly
    ? [
        {
          type: "attribution" as const,
          title: "Ad sales",
          blurb: "Paid orders from Google and Meta ads. Direct, organic, and other visits are left out.",
          superAdminOnly: false
        }
      ]
    : REPORTS;
  const [period, setPeriod] = useState<AdminReportPeriod>("monthly");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [busy, setBusy] = useState<AdminReportType | "agent" | null>(null);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);
  const [agents, setAgents] = useState<ReportAgent[]>([]);
  const [agentId, setAgentId] = useState("");
  const [agentFrom, setAgentFrom] = useState("");
  const [agentTo, setAgentTo] = useState("");
  const [agentErr, setAgentErr] = useState<string | null>(null);

  useEffect(() => {
    if (adsOnly) return;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [year, month] = today.split("-");
    setAgentFrom(`${year}-${month}-01`);
    setAgentTo(today);
    void fetchReportAgents()
      .then((data) => {
        setAgents(data.agents);
        setAgentId((current) => current || data.agents[0]?.id || "");
      })
      .catch(() => setAgentErr("Could not load the admin list"));
  }, [adsOnly]);

  async function onDownload(type: AdminReportType) {
    if (type === "customers" && !isSuper) {
      setDownloadErr("Only super admin can download customer data");
      return;
    }
    if (period === "custom" && (!fromDate || !toDate)) {
      setDownloadErr("Choose a start and end date");
      return;
    }
    if (period === "custom" && fromDate > toDate) {
      setDownloadErr("End date must be on or after the start date");
      return;
    }
    setDownloadErr(null);
    setBusy(type);
    try {
      await downloadAdminReportExcel(
        type,
        period,
        period === "custom" ? { from: fromDate, to: toDate } : undefined
      );
    } catch (e) {
      setDownloadErr(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy(null);
    }
  }

  async function onAgentDownload() {
    if (!agentId) {
      setAgentErr("Choose an admin");
      return;
    }
    if (!agentFrom || !agentTo) {
      setAgentErr("Choose a start and end date");
      return;
    }
    if (agentFrom > agentTo) {
      setAgentErr("End date must be on or after the start date");
      return;
    }
    setAgentErr(null);
    setBusy("agent");
    try {
      await downloadAgentPerformanceExcel(agentId, agentFrom, agentTo);
    } catch (e) {
      setAgentErr(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy(null);
    }
  }

  useAdminPageHeader(
    () => ({
      title: adsOnly ? "Ad sales" : "Store Reports",
      icon: "📊",
      subtitle: adsOnly
        ? "Orders that came from Google or Meta ads. Direct visits and other sources are not in this download."
        : (
        <>
          Operational Excel exports for sales, products, marketing attribution, customers, and payments. Financial
          statements and ledgers live under Accounting → Financial Reports. Customer downloads are
          super-admin only. Sales analytics also appear on the{" "}
          <a href="/admin" style={{ color: "#b98a3e", fontWeight: 700 }}>
            Dashboard
          </a>
          .
        </>
      )
    }),
    [adsOnly]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <div style={card}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "16px"
          }}
        >
          <div>
            <h2
              style={{
                fontSize: "16px",
                fontWeight: 800,
                color: "#1c352a",
                borderLeft: "3px solid #b98a3e",
                paddingLeft: "10px"
              }}
            >
              Download Excel
            </h2>
            <p style={{ fontSize: "12px", color: "#8a7060", marginTop: "4px" }}>
              Gateway sheets use captured payments stored in Sarveda (Razorpay / PayPal / Stripe).
            </p>
          </div>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {PERIODS.map((p) => {
              const active = period === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                    border: "1px solid",
                    borderColor: active ? "#1c352a" : "#e0d8ce",
                    background: active
                      ? "linear-gradient(135deg, #1c352a, #2d5040)"
                      : "#fff",
                    color: active ? "#fffbf5" : "#6b5c52",
                    boxShadow: active ? "0 2px 6px rgba(28,53,42,0.25)" : "none",
                    transition: "all 0.15s"
                  }}
                  onMouseEnter={(e) => {
                    if (active) return;
                    e.currentTarget.style.background = "#faf5ec";
                    e.currentTarget.style.borderColor = "#b98a3e";
                  }}
                  onMouseLeave={(e) => {
                    if (active) return;
                    e.currentTarget.style.background = "#fff";
                    e.currentTarget.style.borderColor = "#e0d8ce";
                  }}
                >
                  {PERIOD_ICONS[p.id]} {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {period === "custom" ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end", marginBottom: "16px" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 700, color: "#4a453c" }}>
              From
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                style={{
                  border: "1px solid #e0d8ce",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  fontSize: "13px",
                  color: "#1c352a",
                  background: "#fff"
                }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 700, color: "#4a453c" }}>
              To
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                style={{
                  border: "1px solid #e0d8ce",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  fontSize: "13px",
                  color: "#1c352a",
                  background: "#fff"
                }}
              />
            </label>
            <p style={{ margin: 0, fontSize: "12px", color: "#8a7060", maxWidth: "280px" }}>
              Dates are India time, from the start of the first day through the end of the last day.
            </p>
          </div>
        ) : null}

        {downloadErr ? (
          <p
            style={{
              color: "#dc2626",
              fontSize: "13px",
              marginBottom: "12px",
              background: "#fef2f2",
              borderRadius: "8px",
              borderLeft: "3px solid #dc2626",
              padding: "10px 14px"
            }}
            role="alert"
          >
            {downloadErr}
          </p>
        ) : null}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "12px"
          }}
        >
          {reports.map((r) => {
            const locked = Boolean(r.superAdminOnly && !isSuper);
            return (
              <div
                key={r.type}
                style={{
                  border: "1px solid #e8e4db",
                  borderRadius: "10px",
                  padding: "14px 16px",
                  background: locked ? "#f3f1ed" : "#faf9f7",
                  borderTop: "3px solid rgba(185,138,62,0.15)",
                  transition: "all 0.2s",
                  cursor: "default",
                  opacity: locked ? 0.85 : 1
                }}
                onMouseEnter={(e) => {
                  if (locked) return;
                  e.currentTarget.style.boxShadow = "0 4px 16px rgba(28,53,42,0.08)";
                  e.currentTarget.style.borderTopColor = "rgba(185,138,62,0.4)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = "none";
                  e.currentTarget.style.borderTopColor = "rgba(185,138,62,0.15)";
                }}
              >
                <p style={{ fontSize: "28px", marginBottom: "8px" }}>{REPORT_ICONS[r.type]}</p>
                <p style={{ fontSize: "15px", fontWeight: 800, color: "#1c352a" }}>
                  {r.title}
                  {r.superAdminOnly ? (
                    <span
                      style={{
                        marginLeft: "8px",
                        fontSize: "10px",
                        fontWeight: 700,
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        color: "#92400e",
                        background: "#fef3c7",
                        borderRadius: "999px",
                        padding: "2px 8px",
                        verticalAlign: "middle"
                      }}
                    >
                      Super admin
                    </span>
                  ) : null}
                </p>
                <p
                  style={{
                    fontSize: "12px",
                    color: "#6b5c52",
                    marginTop: "4px",
                    minHeight: "36px",
                    lineHeight: 1.55
                  }}
                >
                  {r.blurb}
                </p>
                {locked ? (
                  <button
                    type="button"
                    disabled
                    title="Only super admin can download customer data"
                    style={{
                      marginTop: "12px",
                      height: "36px",
                      padding: "0 14px",
                      borderRadius: "8px",
                      border: "1px solid #d6d3d1",
                      background: "#e7e5e4",
                      color: "#78716c",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: "not-allowed",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px"
                    }}
                  >
                    <Lock size={14} /> Locked
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void onDownload(r.type)}
                    style={{
                      marginTop: "12px",
                      height: "36px",
                      padding: "0 14px",
                      borderRadius: "8px",
                      border: "none",
                      background:
                        busy === r.type
                          ? "#4a7c59"
                          : "linear-gradient(135deg, #1c352a, #2d5040)",
                      color: "#fffbf5",
                      fontSize: "12px",
                      fontWeight: 600,
                      cursor: busy !== null ? "wait" : "pointer",
                      opacity: busy !== null && busy !== r.type ? 0.55 : 1,
                      boxShadow: "0 2px 6px rgba(28,53,42,0.2)"
                    }}
                  >
                    {busy === r.type ? "⏳ Preparing..." : "📥 Download .xlsx"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {adsOnly ? null : (
        <div style={card}>
          <h2
            style={{
              fontSize: "16px",
              fontWeight: 800,
              color: "#1c352a",
              borderLeft: "3px solid #b98a3e",
              paddingLeft: "10px"
            }}
          >
            Sales admin performance
          </h2>
          <p style={{ fontSize: "12px", color: "#8a7060", marginTop: "8px", lineHeight: 1.55, maxWidth: "640px" }}>
            Sales this admin attended, the value of each successful order, and a 2% incentive. Pending, cancelled,
            and refunded orders are left out. A sale counts when the admin owns the customer chat or the CRM deal.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end", marginTop: "16px" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 700, color: "#4a453c" }}>
              Admin
              <select
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}
                style={{
                  border: "1px solid #e0d8ce",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  fontSize: "13px",
                  color: "#1c352a",
                  background: "#fff",
                  minWidth: "220px"
                }}
              >
                {agents.length === 0 ? <option value="">No admins</option> : null}
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name?.trim() || agent.email} ({agent.email})
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 700, color: "#4a453c" }}>
              From
              <input
                type="date"
                value={agentFrom}
                onChange={(e) => setAgentFrom(e.target.value)}
                style={{ border: "1px solid #e0d8ce", borderRadius: "8px", padding: "8px 10px", fontSize: "13px", color: "#1c352a" }}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px", fontWeight: 700, color: "#4a453c" }}>
              To
              <input
                type="date"
                value={agentTo}
                onChange={(e) => setAgentTo(e.target.value)}
                style={{ border: "1px solid #e0d8ce", borderRadius: "8px", padding: "8px 10px", fontSize: "13px", color: "#1c352a" }}
              />
            </label>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void onAgentDownload()}
              style={{
                height: "36px",
                padding: "0 14px",
                borderRadius: "8px",
                border: "none",
                background: busy === "agent" ? "#4a7c59" : "linear-gradient(135deg, #1c352a, #2d5040)",
                color: "#fffbf5",
                fontSize: "12px",
                fontWeight: 600,
                cursor: busy !== null ? "wait" : "pointer"
              }}
            >
              {busy === "agent" ? "Preparing..." : "Download .xlsx"}
            </button>
          </div>
          {agentErr ? (
            <p style={{ color: "#dc2626", fontSize: "13px", marginTop: "12px" }} role="alert">
              {agentErr}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
