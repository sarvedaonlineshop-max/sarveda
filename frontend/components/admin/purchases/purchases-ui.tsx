"use client";

import Link from "next/link";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import {
  AccountingAlert,
  AccountingEmptyState,
  AccountingMetricCard,
  AccountingPageHeader,
  AccountingQuickAction,
  AccountingSectionCard,
  AccountingSectionHeader,
  AccountingStatusBadge,
  accountingButtonClass,
  accountingInputClass,
  accountingUi,
  type AccountingBadgeTone
} from "@/components/admin/accounting/accounting-ui";

export {
  AccountingAlert,
  AccountingEmptyState,
  AccountingMetricCard,
  AccountingPageHeader,
  AccountingQuickAction,
  AccountingSectionCard,
  AccountingSectionHeader,
  AccountingStatusBadge,
  accountingButtonClass,
  accountingInputClass,
  accountingUi
};

export function PurchasesPageShell({
  title,
  subtitle,
  actions,
  leading,
  children,
  compact
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  leading?: ReactNode;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "space-y-4" : "space-y-5"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-1">
          {leading}
          <AccountingPageHeader title={title} subtitle={subtitle} />
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function PoBackLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      aria-label="Back"
      className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1c352a] hover:bg-[#f3eee6]"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
    </Link>
  );
}

export function isSarvedaWarehouseLabel(label: string): boolean {
  return /sarveda/i.test(label);
}

type CatalogHit = { variantId: string; itemName: string; sku: string };

export function PoCatalogHits<T extends CatalogHit>({
  anchor,
  hits,
  onPick
}: {
  anchor: HTMLElement | null;
  hits: T[];
  onPick: (hit: T) => void;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    if (!anchor || hits.length === 0) {
      setRect(null);
      return;
    }
    const update = () => setRect(anchor.getBoundingClientRect());
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, hits]);

  if (!rect || hits.length === 0 || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="max-h-56 overflow-auto rounded-lg border border-[#e8e2d9] bg-white shadow-lg"
      style={{
        position: "fixed",
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, 280),
        zIndex: 80
      }}
    >
      {hits.map((hit) => (
        <button
          key={hit.variantId}
          type="button"
          className="block w-full px-3 py-2 text-left text-sm text-[#2c2420] hover:bg-[#faf5ec]"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(hit)}
        >
          {hit.itemName} · {hit.sku}
        </button>
      ))}
    </div>,
    document.body
  );
}

export function PurchasesFilterBar({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex flex-wrap items-end gap-3 rounded-[12px] border bg-white p-3 sm:p-4"
      style={{ borderColor: accountingUi.border }}
    >
      {children}
    </div>
  );
}

export function PurchasesTableWrap({ children }: { children: ReactNode }) {
  return (
    <div
      className="overflow-x-auto rounded-[12px] border bg-white"
      style={{ borderColor: accountingUi.border }}
    >
      {children}
    </div>
  );
}

export function purchasesTh(right = false): string {
  return `px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#8a7060] ${
    right ? "text-right" : "text-left"
  }`;
}

export function purchasesTd(right = false): string {
  return `px-3 py-[11px] text-[13px] text-[#2c2420] ${right ? "text-right tabular-nums" : ""}`;
}

export function PurchasesDocLink({
  href,
  children
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="font-semibold text-[#1c352a] underline-offset-2 transition-colors hover:text-[#2d5040] hover:underline"
    >
      {children}
    </Link>
  );
}

export function moneyClass(): string {
  return "tabular-nums font-semibold text-[#1c352a]";
}

export function fmtPurchasesDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function poStatusLabel(status: string): string {
  const map: Record<string, string> = {
    DRAFT: "Draft",
    SENT: "Shared",
    PARTIALLY_RECEIVED: "Partially Received",
    RECEIVED: "Received",
    CANCELLED: "Cancelled"
  };
  return map[status] ?? status.replace(/_/g, " ");
}

export function poApprovalLabel(status: string | null | undefined): string {
  const map: Record<string, string> = {
    NOT_REQUESTED: "Not requested",
    PENDING: "Waiting for Partha",
    APPROVED: "Approved",
    NEEDS_UPDATE: "Requires update",
    DENIED: "Denied"
  };
  return map[status ?? ""] ?? "Not requested";
}

export function poApprovalTone(status: string | null | undefined): AccountingBadgeTone {
  if (status === "APPROVED") return "success";
  if (status === "PENDING") return "info";
  if (status === "NEEDS_UPDATE") return "warning";
  if (status === "DENIED") return "error";
  return "neutral";
}

export function poFulfillmentLabel(fulfillment: string | null | undefined): string {
  return fulfillment === "DROPSHIP" ? "Dropshipping" : "Sarveda warehouse";
}

export function poReadyToShare(po: { fulfillment?: string | null; approvalStatus?: string | null }): boolean {
  return po.fulfillment === "DROPSHIP" || po.approvalStatus === "APPROVED";
}

export function poStatusTone(status: string): AccountingBadgeTone {
  if (status === "RECEIVED") return "success";
  if (status === "PARTIALLY_RECEIVED" || status === "SENT") return "info";
  if (status === "CANCELLED") return "error";
  return "neutral";
}

export function billStatusLabel(status: string): string {
  const map: Record<string, string> = {
    DRAFT: "Draft",
    OPEN: "Open",
    PAID: "Paid",
    VOID: "Void"
  };
  return map[status] ?? status;
}

export function billStatusTone(status: string, overdue = false): AccountingBadgeTone {
  if (overdue && status === "OPEN") return "error";
  if (status === "PAID") return "success";
  if (status === "OPEN") return "warning";
  if (status === "VOID") return "error";
  return "neutral";
}

export function expenseStatusLabel(status: string): string {
  return status === "RECORDED" ? "Recorded" : status === "DRAFT" ? "Draft" : status;
}

export function expenseStatusTone(status: string): AccountingBadgeTone {
  return status === "RECORDED" ? "success" : "neutral";
}

export function isBillOverdue(dueDate: string | null | undefined, status: string): boolean {
  if (status !== "OPEN" || !dueDate) return false;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due < today;
}

export function fieldLabelClass(): string {
  return "block text-xs font-semibold text-[#6b5c52]";
}

export function FormSection({
  title,
  description,
  children,
  compact
}: {
  title: string;
  description?: string;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <AccountingSectionCard className={compact ? "!p-3 sm:!p-4" : undefined}>
      <AccountingSectionHeader title={title} description={description} />
      <div className={`grid sm:grid-cols-2 ${compact ? "gap-2.5" : "gap-3"}`}>{children}</div>
    </AccountingSectionCard>
  );
}
