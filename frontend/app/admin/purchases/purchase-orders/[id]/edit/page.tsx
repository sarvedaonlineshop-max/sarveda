"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchAdminPickupLocations, type AdminPickupLocationRow } from "@/lib/admin-api";
import { useAdminUser } from "@/components/admin/AdminUserContext";
import {
  canRequestPurchaseApproval,
  fetchPurchaseOrder,
  patchPurchaseOrder,
  searchPurchasesCatalog,
  type CatalogSearchItem,
  type LineDraft,
  type PurchaseFulfillment
} from "@/lib/purchases-api";
import {
  AccountingAlert,
  AccountingSectionCard,
  AccountingSectionHeader,
  FormSection,
  isSarvedaWarehouseLabel,
  PoBackLink,
  PoCatalogHits,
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

function dateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}

export default function EditPurchaseOrderPage() {
  const params = useParams();
  const id = String(params.id);
  const router = useRouter();
  const me = useAdminUser();
  const canAct = canRequestPurchaseApproval(me?.email);
  const [locations, setLocations] = useState<AdminPickupLocationRow[]>([]);
  const [vendorPickupLocationId, setVendorPickupLocationId] = useState("");
  const [fulfillment, setFulfillment] = useState<PurchaseFulfillment>("WAREHOUSE");
  const [searchAnchor, setSearchAnchor] = useState<HTMLInputElement | null>(null);
  const [openSearch, setOpenSearch] = useState<number | null>(null);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [searchQ, setSearchQ] = useState<Record<number, string>>({});
  const [searchHits, setSearchHits] = useState<Record<number, CatalogSearchItem[]>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const locs = await fetchAdminPickupLocations({ status: "active" });
        setLocations(locs);
        const { item } = await fetchPurchaseOrder(id);
        const match = locs.find(
          (l) => l.label.trim().toLowerCase() === (item.vendor?.name ?? "").trim().toLowerCase()
        );
        setVendorPickupLocationId(match?.id ?? "");
        setFulfillment(item.fulfillment === "DROPSHIP" ? "DROPSHIP" : "WAREHOUSE");
        setExpectedDeliveryDate(dateInputValue(item.expectedDeliveryDate));
        setNotes(item.notes ?? "");
        setTerms(item.termsAndConditions ?? "");
        setLines(
          (item.lines ?? []).map((line) => ({
            variantId: line.variantId,
            itemName: line.itemName,
            sku: line.sku,
            hsnCode: line.hsnCode,
            quantity: line.quantity,
            rateInPaise: line.rateInPaise,
            taxClass: line.taxClass
          }))
        );
        setLocked(item.status !== "DRAFT");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Could not load this purchase order");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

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
    const validLines = lines.filter((l) => l.itemName.trim() && l.quantity > 0);
    if (!vendorPickupLocationId || validLines.length === 0) {
      setErr("Choose a vendor and at least one item");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await patchPurchaseOrder(id, {
        vendorPickupLocationId,
        fulfillment,
        pickupLocationId: null,
        paymentTerms: "Due on Receipt",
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
      router.push(`/admin/purchases/purchase-orders/${id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-[#8a7060]">Loading purchase order…</p>;
  if (!canAct) {
    return <AccountingAlert tone="error">Only Shiva, Accounts, Partha, or Arjun can edit a purchase order.</AccountingAlert>;
  }
  if (locked) {
    return (
      <AccountingAlert tone="error">
        This purchase order has already been shared and can no longer be edited.{" "}
        <Link href={`/admin/purchases/purchase-orders/${id}`} className="underline">
          Back to the purchase order
        </Link>
      </AccountingAlert>
    );
  }

  return (
    <PurchasesPageShell
      title="Edit purchase order"
      compact
      leading={<PoBackLink href={`/admin/purchases/purchase-orders/${id}`} />}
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
            <option value="" hidden />
            {locations
              .filter((l) => !isSarvedaWarehouseLabel(l.label) || l.id === vendorPickupLocationId)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
          </select>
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
      </FormSection>

      <FormSection compact title="Ship to">
        <fieldset className={`${fieldLabelClass()} sm:col-span-2`}>
          <label className="mb-2 flex items-center gap-2 text-sm text-[#2c2420]">
            <input type="radio" name="fulfillment" checked={fulfillment === "DROPSHIP"} onChange={() => setFulfillment("DROPSHIP")} />
            <span>Dropshipping</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-[#2c2420]">
            <input type="radio" name="fulfillment" checked={fulfillment === "WAREHOUSE"} onChange={() => setFulfillment("WAREHOUSE")} />
            <span>Sarveda warehouse</span>
          </label>
        </fieldset>
      </FormSection>

      <AccountingSectionCard className="!p-0">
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
              {lines.map((line, idx) => (
                <tr key={idx} className="border-b border-[#f0ece6]">
                  <td className={`${purchasesTd()} relative min-w-[220px]`}>
                    <input
                      className={accountingInputClass()}
                      value={searchQ[idx] ?? line.itemName}
                      onFocus={(e) => {
                        setOpenSearch(idx);
                        setSearchAnchor(e.currentTarget);
                      }}
                      onChange={(e) => {
                        setOpenSearch(idx);
                        setSearchAnchor(e.currentTarget);
                        void searchRow(idx, e.target.value);
                        setLines((prev) => {
                          const next = [...prev];
                          next[idx] = { ...next[idx], itemName: e.target.value };
                          return next;
                        });
                      }}
                    />
                    <PoCatalogHits
                      anchor={openSearch === idx ? searchAnchor : null}
                      hits={searchHits[idx] ?? []}
                      onPick={(hit) => pickItem(idx, hit)}
                    />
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
              ))}
            </tbody>
          </table>
        </PurchasesTableWrap>
        <div className="border-t border-[#e8e2d9] px-4 py-3">
          <button type="button" className="text-sm font-semibold text-[#1c352a] underline-offset-2 hover:underline" onClick={() => setLines((l) => [...l, emptyLine()])}>
            + Add Item
          </button>
        </div>
      </AccountingSectionCard>

      <FormSection compact title="Notes">
        <label className={`${fieldLabelClass()} sm:col-span-2`}>
          Notes (optional)
          <textarea className={`${accountingInputClass()} h-auto min-h-[4rem] py-2`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <label className={`${fieldLabelClass()} sm:col-span-2`}>
          Terms &amp; conditions (optional)
          <textarea className={`${accountingInputClass()} h-auto min-h-[4rem] py-2`} rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
        </label>
      </FormSection>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className={accountingButtonClass("primary")}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </PurchasesPageShell>
  );
}
