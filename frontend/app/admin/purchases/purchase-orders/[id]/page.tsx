"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAdminUser } from "@/components/admin/AdminUserContext";
import {
  canRequestPurchaseApproval,
  downloadPurchaseOrderPdf,
  fetchPurchaseOrder,
  fetchPurchaseOrderSalesLink,
  receivePurchaseOrder,
  requestPurchaseOrderApproval,
  sharePurchaseOrderOnWhatsApp,
  type PoLine,
  type PurchaseOrderRow
} from "@/lib/purchases-api";
import {
  AccountingAlert,
  AccountingSectionCard,
  AccountingSectionHeader,
  AccountingStatusBadge,
  PurchasesPageShell,
  PurchasesTableWrap,
  accountingButtonClass,
  accountingInputClass,
  PoBackLink,
  fmtPurchasesDate,
  poApprovalLabel,
  poApprovalTone,
  poFulfillmentLabel,
  poReadyToShare,
  poStatusLabel,
  poStatusTone,
  purchasesTd,
  purchasesTh
} from "@/components/admin/purchases/purchases-ui";

export default function PurchaseOrderDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const me = useAdminUser();
  const canAct = canRequestPurchaseApproval(me?.email);
  const [po, setPo] = useState<PurchaseOrderRow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiveQty, setReceiveQty] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setErr(null);
    try {
      const data = await fetchPurchaseOrder(id);
      setPo(data.item);
      const init: Record<string, number> = {};
      for (const l of data.item.lines ?? []) {
        init[l.id] = Math.max(0, l.quantity - l.receivedQty);
      }
      setReceiveQty(init);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load PO");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (po?.approvalStatus !== "PENDING") return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [po?.approvalStatus, load]);

  async function openSalesFlow() {
    setBusy(true);
    setErr(null);
    try {
      const link = await fetchPurchaseOrderSalesLink(id);
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not open the sales flow");
    } finally {
      setBusy(false);
    }
  }

  async function requestApproval() {
    setBusy(true);
    setErr(null);
    try {
      await requestPurchaseOrderApproval(id);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not request approval");
    } finally {
      setBusy(false);
    }
  }

  async function shareWithVendor() {
    setBusy(true);
    setErr(null);
    try {
      await sharePurchaseOrderOnWhatsApp(id);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not share this purchase order");
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!po) return;
    setBusy(true);
    setErr(null);
    try {
      await downloadPurchaseOrderPdf(id, po.poNumber);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not download the PDF");
    } finally {
      setBusy(false);
    }
  }

  async function receiveGoods() {
    if (!po?.lines) return;
    const lines = po.lines
      .filter((l) => (receiveQty[l.id] ?? 0) > 0)
      .map((l) => ({ poLineId: l.id, quantityReceived: receiveQty[l.id] }));
    if (lines.length === 0) {
      setErr("Enter quantities to receive");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await receivePurchaseOrder(id, { lines });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Receive failed");
    } finally {
      setBusy(false);
    }
  }

  if (!po && !err) {
    return <p className="text-sm text-[#8a7060]">Loading purchase order…</p>;
  }
  if (!po) {
    return <AccountingAlert tone="error">{err}</AccountingAlert>;
  }

  const canReceive = po.status === "SENT" || po.status === "PARTIALLY_RECEIVED";
  const locked = po.status !== "DRAFT";
  const ready = poReadyToShare(po);
  const dropship = po.fulfillment === "DROPSHIP";

  return (
    <PurchasesPageShell
      title={po.poNumber}
      subtitle={`${po.vendor?.name ?? "Vendor"} · ${fmtPurchasesDate(po.orderDate)}`}
      leading={<PoBackLink href="/admin/purchases/purchase-orders" />}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <AccountingStatusBadge tone={poApprovalTone(po.approvalStatus)}>
            {dropship ? "Ready" : poApprovalLabel(po.approvalStatus)}
          </AccountingStatusBadge>
          <AccountingStatusBadge tone={poStatusTone(po.status)}>
            {poStatusLabel(po.status)}
          </AccountingStatusBadge>
          {ready ? (
            <button type="button" disabled={busy} onClick={() => void downloadPdf()} className={accountingButtonClass("secondary", true)}>
              Download PDF
            </button>
          ) : null}
          {canAct && !locked ? (
            <Link href={`/admin/purchases/purchase-orders/${po.id}/edit`} className={accountingButtonClass("secondary", true)}>
              Edit
            </Link>
          ) : null}
          {!dropship ? (
            <button type="button" disabled={busy} onClick={() => void openSalesFlow()} className={accountingButtonClass("secondary", true)}>
              Sales flow
            </button>
          ) : null}
          {canAct && !locked && !dropship ? (
            <button type="button" disabled={busy} onClick={() => void requestApproval()} className={accountingButtonClass("primary", true)}>
              {busy ? "Sending…" : "Request approval"}
            </button>
          ) : null}
          {canAct && ready ? (
            <button type="button" disabled={busy} onClick={() => void shareWithVendor()} className={accountingButtonClass("success", true)}>
              {busy ? "Opening…" : "Share on WhatsApp"}
            </button>
          ) : null}
        </div>
      }
    >
      {err ? <AccountingAlert tone="error">{err}</AccountingAlert> : null}

      <AccountingSectionCard>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a7060]">Vendor</p>
            <p className="mt-1 font-semibold text-[#1c352a]">{po.vendor?.name ?? "—"}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a7060]">Order date</p>
            <p className="mt-1 text-sm">{fmtPurchasesDate(po.orderDate)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a7060]">
              Expected delivery
            </p>
            <p className="mt-1 text-sm">{fmtPurchasesDate(po.expectedDeliveryDate)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8a7060]">Ship to</p>
            <p className="mt-1 text-sm">{poFulfillmentLabel(po.fulfillment)}</p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 border-t border-[#f0ece6] pt-4 text-sm sm:grid-cols-3">
          <p>
            <span className="text-[#8a7060]">Warehouse: </span>
            {po.fulfillment === "WAREHOUSE" ? po.pickupLocation?.label ?? "Rasudhi warehouse, Mysore" : "—"}
          </p>
        </div>
        {po.notes ? <p className="mt-3 text-sm text-[#4a3f38]">{po.notes}</p> : null}
      </AccountingSectionCard>

      <AccountingSectionCard className="!p-0 overflow-hidden">
        <div className="border-b border-[#e8e2d9] px-4 py-3 sm:px-5">
          <AccountingSectionHeader title="Line items" />
        </div>
        <PurchasesTableWrap>
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#e8e2d9]">
                <th className={purchasesTh()}>Item</th>
                <th className={purchasesTh()}>SKU</th>
                <th className={purchasesTh(true)}>Ordered</th>
                <th className={purchasesTh(true)}>Received</th>
                {canReceive ? <th className={purchasesTh(true)}>Receive now</th> : null}
              </tr>
            </thead>
            <tbody>
              {(po.lines ?? []).map((l: PoLine) => (
                <tr key={l.id} className="h-11 border-b border-[#f0ece6] last:border-0">
                  <td className={purchasesTd()}>{l.itemName}</td>
                  <td className={`${purchasesTd()} font-mono text-[12px]`}>{l.sku ?? "—"}</td>
                  <td className={purchasesTd(true)}>{l.quantity}</td>
                  <td className={purchasesTd(true)}>{l.receivedQty}</td>
                  {canReceive ? (
                    <td className={purchasesTd(true)}>
                      <input
                        type="number"
                        min={0}
                        max={l.quantity - l.receivedQty}
                        className={`${accountingInputClass()} ml-auto w-20`}
                        value={receiveQty[l.id] ?? 0}
                        onChange={(e) =>
                          setReceiveQty((s) => ({
                            ...s,
                            [l.id]: parseInt(e.target.value, 10) || 0
                          }))
                        }
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </PurchasesTableWrap>
      </AccountingSectionCard>

      {canReceive ? (
        <AccountingSectionCard>
          <AccountingSectionHeader title="Receive goods" />
          <button
            type="button"
            disabled={busy}
            onClick={() => void receiveGoods()}
            className={accountingButtonClass("success")}
          >
            {busy ? "Receiving…" : "Mark Received Quantities"}
          </button>
        </AccountingSectionCard>
      ) : null}
    </PurchasesPageShell>
  );
}
