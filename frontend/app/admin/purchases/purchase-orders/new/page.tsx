"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchAdminPickupLocations, type AdminPickupLocationRow } from "@/lib/admin-api";
import {
  postPurchaseOrder,
  searchPurchasesCatalog,
  type CatalogSearchItem,
  type LineDraft
} from "@/lib/purchases-api";
import {
  AccountingAlert,
  AccountingSectionCard,
  AccountingSectionHeader,
  FormSection,
  PurchasesPageShell,
  PurchasesTableWrap,
  accountingButtonClass,
  accountingInputClass,
  fieldLabelClass,
  purchasesTd,
  purchasesTh
} from "@/components/admin/purchases/purchases-ui";

function emptyLine(): LineDraft {
  return { itemName: "", quantity: 1, rateInPaise: 0, variantId: null };
}

export default function NewPurchaseOrderPage() {
  const router = useRouter();
  const [locations, setLocations] = useState<AdminPickupLocationRow[]>([]);
  const [vendorPickupLocationId, setVendorPickupLocationId] = useState("");
  const [fulfillment, setFulfillment] = useState<"" | "DROPSHIP" | "WAREHOUSE">("");
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("Due on Receipt");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [searchQ, setSearchQ] = useState<Record<number, string>>({});
  const [searchHits, setSearchHits] = useState<Record<number, CatalogSearchItem[]>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void fetchAdminPickupLocations({ status: "active" }).then(setLocations);
  }, []);

  async function searchRow(idx: number, q: string) {
    setSearchQ((s) => ({ ...s, [idx]: q }));
    if (q.trim().length < 2) {
      setSearchHits((s) => ({ ...s, [idx]: [] }));
      return;
    }
    const data = await searchPurchasesCatalog(q.trim());
    setSearchHits((s) => ({ ...s, [idx]: data.items }));
  }

  function pickItem(idx: number, item: CatalogSearchItem) {
    setLines((prev) => {
      const next = [...prev];
      next[idx] = {
        variantId: item.variantId,
        itemName: item.itemName,
        sku: item.sku,
        hsnCode: item.hsnCode,
        taxClass: item.taxClass,
        quantity: next[idx]?.quantity ?? 1,
        rateInPaise: item.rateInPaise
      };
      return next;
    });
    setSearchHits((s) => ({ ...s, [idx]: [] }));
    setSearchQ((s) => ({ ...s, [idx]: item.itemName }));
  }

  async function save() {
    if (!vendorPickupLocationId) {
      setErr("Select a vendor");
      return;
    }
    if (fulfillment !== "DROPSHIP" && fulfillment !== "WAREHOUSE") {
      setErr("Choose dropshipping or To Sarveda warehouse");
      return;
    }
    const validLines = lines.filter((l) => l.itemName.trim() && l.quantity > 0);
    if (validLines.length === 0) {
      setErr("Add at least one line item");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const { item } = await postPurchaseOrder({
        vendorPickupLocationId,
        fulfillment,
        pickupLocationId: fulfillment === "WAREHOUSE" ? pickupLocationId || null : null,
        referenceNumber: referenceNumber || null,
        paymentTerms,
        expectedDeliveryDate: expectedDeliveryDate || null,
        notes: notes || null,
        termsAndConditions: terms || null,
        lines: validLines.map((l) => ({
          variantId: l.variantId,
          itemName: l.itemName,
          sku: l.sku,
          hsnCode: l.hsnCode,
          quantity: l.quantity,
          rateInPaise: l.rateInPaise,
          taxClass: l.taxClass
        }))
      });
      router.push(`/admin/purchases/purchase-orders/${item.id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PurchasesPageShell
      title="New purchase order"
      compact
      actions={
        <Link href="/admin/purchases/purchase-orders" className={accountingButtonClass("secondary")}>
          Back
        </Link>
      }
    >
      {err ? <AccountingAlert tone="error">{err}</AccountingAlert> : null}

      <FormSection compact title="Vendor">
        <label className={fieldLabelClass()}>
          Vendor *
          <select
            className={accountingInputClass()}
            value={vendorPickupLocationId}
            onChange={(e) => setVendorPickupLocationId(e.target.value)}
          >
            <option value="">Select vendor</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldLabelClass()}>
          Reference
          <input
            className={accountingInputClass()}
            value={referenceNumber}
            onChange={(e) => setReferenceNumber(e.target.value)}
          />
        </label>
        <label className={fieldLabelClass()}>
          Expected delivery date
          <input
            type="date"
            className={accountingInputClass()}
            value={expectedDeliveryDate}
            onChange={(e) => setExpectedDeliveryDate(e.target.value)}
          />
        </label>
        <label className={fieldLabelClass()}>
          Payment terms
          <input
            className={accountingInputClass()}
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
          />
        </label>
      </FormSection>

      <FormSection compact title="Ship to">
        <fieldset className={`${fieldLabelClass()} sm:col-span-2`}>
          <legend className="mb-2 text-sm font-semibold text-[#2c2420]">Ship to *</legend>
          <label className="mb-2 flex items-center gap-2 text-sm text-[#2c2420]">
            <input
              type="radio"
              name="fulfillment"
              checked={fulfillment === "DROPSHIP"}
              onChange={() => setFulfillment("DROPSHIP")}
            />
            <span>Dropshipping</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-[#2c2420]">
            <input
              type="radio"
              name="fulfillment"
              checked={fulfillment === "WAREHOUSE"}
              onChange={() => setFulfillment("WAREHOUSE")}
            />
            <span>Sarveda warehouse</span>
          </label>
        </fieldset>
        {fulfillment === "WAREHOUSE" ? (
          <label className={`${fieldLabelClass()} sm:col-span-2`}>
            Warehouse
            <select
              className={accountingInputClass()}
              value={pickupLocationId}
              onChange={(e) => setPickupLocationId(e.target.value)}
            >
              <option value="">Rasudhi warehouse, Mysore</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </FormSection>

      <AccountingSectionCard className="!p-0 overflow-hidden">
        <div className="border-b border-[#e8e2d9] px-3 py-2.5 sm:px-4">
          <AccountingSectionHeader title="Items" />
        </div>
        <PurchasesTableWrap>
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#e8e2d9]">
                <th className={purchasesTh()}>Item / Description</th>
                <th className={purchasesTh()}>SKU</th>
                <th className={purchasesTh(true)}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => {
                return (
                  <tr key={idx} className="border-b border-[#f0ece6]">
                    <td className={`${purchasesTd()} relative min-w-[220px]`}>
                      <input
                        className={accountingInputClass()}
                        value={searchQ[idx] ?? line.itemName}
                        onChange={(e) => {
                          void searchRow(idx, e.target.value);
                          setLines((prev) => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], itemName: e.target.value };
                            return next;
                          });
                        }}
                        placeholder="Search catalog…"
                      />
                      {(searchHits[idx]?.length ?? 0) > 0 ? (
                        <div className="absolute z-20 mt-1 max-h-40 w-[min(100%,22rem)] overflow-auto rounded-lg border border-[#e8e2d9] bg-white shadow-md">
                          {searchHits[idx]?.map((hit) => (
                            <button
                              key={hit.variantId}
                              type="button"
                              className="block w-full px-2 py-1.5 text-left text-xs hover:bg-[#faf5ec]"
                              onClick={() => pickItem(idx, hit)}
                            >
                              {hit.itemName} · {hit.sku}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td className={`${purchasesTd()} font-mono text-[12px]`}>{line.sku ?? "—"}</td>
                    <td className={purchasesTd(true)}>
                      <input
                        type="number"
                        min={1}
                        className={`${accountingInputClass()} ml-auto w-20`}
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], quantity: parseInt(e.target.value, 10) || 1 };
                            return next;
                          })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PurchasesTableWrap>
        <div className="border-t border-[#e8e2d9] px-4 py-3">
          <button
            type="button"
            className="text-sm font-semibold text-[#1c352a] underline-offset-2 hover:underline"
            onClick={() => setLines((l) => [...l, emptyLine()])}
          >
            + Add Item
          </button>
        </div>
      </AccountingSectionCard>

      <div>
        <FormSection compact title="Notes">
          <label className={`${fieldLabelClass()} sm:col-span-2`}>
            Notes
            <textarea
              className={`${accountingInputClass()} h-auto min-h-[4rem] py-2`}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <label className={`${fieldLabelClass()} sm:col-span-2`}>
            Terms &amp; conditions
            <textarea
              className={`${accountingInputClass()} h-auto min-h-[4rem] py-2`}
              rows={2}
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
            />
          </label>
        </FormSection>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className={accountingButtonClass("primary")}
        >
          {busy ? "Saving…" : "Save purchase order"}
        </button>
        <Link href="/admin/purchases/purchase-orders" className={accountingButtonClass("secondary")}>
          Cancel
        </Link>
      </div>
    </PurchasesPageShell>
  );
}
