import { prisma } from "../../config/db";
import { logger } from "../../config/logger";
import { presignGetObjectUrl, uploadPdf } from "../../config/s3";
import { sendWhatsAppNamedTemplate, toWhatsAppE164 } from "../notifications/whatsapp";
import { sendWhatsAppButtons, sendWhatsAppText } from "../whatsapp/whatsapp-interactive";
import { buildPurchaseOrderPdf } from "./purchase-order-pdf";
import { purchaseOrderSalesUrl } from "./purchase-order-sales.logic";

/** Temporary testing approver. Switch back to arjun@sarveda.com when testing is finished. */
const APPROVER_EMAIL = "partha@sarveda.com";
/** Utility template with Approve and Deny. Works before the approver has written in. */
const PO_APPROVAL_TEMPLATE = "purchase_order_approval";
const REQUESTER_EMAILS = new Set([
  "shiva@sarveda.com",
  "accounts@sarveda.com",
  "sowmya@sarveda.com",
  "partha@sarveda.com",
  "arjun@sarveda.com"
]);

export function canRequestPurchaseApproval(email: string | null | undefined): boolean {
  return REQUESTER_EMAILS.has((email ?? "").trim().toLowerCase());
}

function last10(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function sellerWarehouseLines(): string[] {
  const address =
    process.env.SELLER_ADDRESS?.trim() ||
    "Plot No. B, Part 2, RASUDHI WAREHOUSE\nKIADB Industrial Housing Layout, Hebbal 2nd stage\nMysore Karnataka 570016\nIndia";
  const name = process.env.SELLER_LEGAL_NAME?.trim() || "Sarveda Life Private Limited";
  return [name, ...address.split(/\n+/).map((line) => line.trim()).filter(Boolean)];
}

export async function renderPurchaseOrderPdf(id: string): Promise<{ poNumber: string; pdf: Buffer }> {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      vendor: { select: { name: true, gstin: true } },
      pickupLocation: {
        select: {
          label: true,
          contactPerson: true,
          phone: true,
          line1: true,
          line2: true,
          city: true,
          state: true,
          postalCode: true,
          country: true
        }
      },
      lines: { orderBy: { sortOrder: "asc" } }
    }
  });
  if (!po) throw new Error("Purchase order not found");

  const pickupLines = po.pickupLocation
    ? [
        po.pickupLocation.label,
        [po.pickupLocation.line1, po.pickupLocation.line2].filter(Boolean).join(", "),
        [po.pickupLocation.city, po.pickupLocation.state, po.pickupLocation.postalCode].filter(Boolean).join(", "),
        po.pickupLocation.country || "India",
        po.pickupLocation.contactPerson ? `Contact: ${po.pickupLocation.contactPerson}` : "",
        po.pickupLocation.phone ? `Phone: ${po.pickupLocation.phone}` : ""
      ].filter(Boolean)
    : [];
  const warehouseLines =
    po.fulfillment === "WAREHOUSE"
      ? po.pickupLocation?.line1 || po.pickupLocation?.city
        ? pickupLines
        : sellerWarehouseLines()
      : [];

  const pdf = await buildPurchaseOrderPdf({
    poNumber: po.poNumber,
    orderDate: po.orderDate,
    vendorName: po.vendor.name,
    vendorGstin: po.vendor.gstin,
    fulfillment: po.fulfillment,
    warehouseLines,
    paymentTerms: po.paymentTerms,
    expectedDelivery: po.expectedDeliveryDate
      ? po.expectedDeliveryDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
      : null,
    notes: po.notes,
    lines: po.lines.map((line) => ({
      itemName: line.itemName,
      sku: line.sku,
      quantity: line.quantity,
      rateInPaise: line.rateInPaise,
      lineTotalInPaise: line.lineTotalInPaise
    })),
    totalInPaise: po.totalInPaise
  });
  return { poNumber: po.poNumber, pdf };
}

async function approverPhone(): Promise<string> {
  const user = await prisma.user.findFirst({
    where: { email: APPROVER_EMAIL, deletedAt: null },
    select: { phone: true }
  });
  const phone = toWhatsAppE164(user?.phone);
  if (!phone) throw new Error("The approver's admin profile has no mobile number, so the approval message cannot be sent.");
  return phone;
}

/** Session messages only deliver if this phone wrote to Sarveda within 24 hours. */
async function approverSessionOpen(phone: string): Promise<boolean> {
  const tail = last10(phone);
  if (!tail) return false;
  const thread = await prisma.enquiryThread.findFirst({
    where: { waPhone: { endsWith: tail }, lastCustomerMessageAt: { not: null } },
    orderBy: { lastCustomerMessageAt: "desc" },
    select: { lastCustomerMessageAt: true }
  });
  if (!thread?.lastCustomerMessageAt) return false;
  return Date.now() - thread.lastCustomerMessageAt.getTime() <= 24 * 60 * 60 * 1000;
}

export async function requestPurchaseOrderApproval(id: string, requesterEmail: string) {
  if (!canRequestPurchaseApproval(requesterEmail)) {
    throw new Error("Only Shiva, Accounts, Partha, or Arjun can request purchase order approval.");
  }
  const existing = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: {
      vendor: { select: { name: true } },
      lines: { orderBy: { sortOrder: "asc" }, select: { itemName: true, quantity: true } }
    }
  });
  if (!existing) throw new Error("Purchase order not found");
  if (existing.fulfillment === "DROPSHIP") {
    throw new Error("Dropshipping does not need approval.");
  }
  if (existing.status === "CANCELLED" || existing.status === "RECEIVED") {
    throw new Error("This purchase order can no longer be sent for approval.");
  }

  const phone = await approverPhone();
  const salesUrl = purchaseOrderSalesUrl(existing.id);
  const itemLine =
    `${existing.lines.map((line) => `${line.itemName} — Qty ${line.quantity}`).join(" | ") || "No items listed"} | Sales ${salesUrl}`;
  const sessionBody = [
    existing.poNumber,
    existing.lines.map((line) => `${line.itemName}\nQty ${line.quantity}`).join("\n\n"),
    `Sales flow:\n${salesUrl}`,
    "Ship to: Sarveda warehouse"
  ]
    .filter(Boolean)
    .join("\n\n");
  const buttons = [
    { id: `po:approve:${id}`, title: "Approve" },
    { id: `po:deny:${id}`, title: "Deny" }
  ];
  const templateName = process.env.WHATSAPP_PO_APPROVAL_TEMPLATE?.trim() || PO_APPROVAL_TEMPLATE;
  const bodyParams = [existing.poNumber, itemLine, "Sarveda warehouse"];

  try {
    try {
      await sendWhatsAppNamedTemplate(phone, templateName, bodyParams, undefined, null, {
        textHeader: existing.vendor.name,
        quickReplyPayloads: buttons.map((button) => button.id)
      });
    } catch (withPayload) {
      logger.warn("purchase_order_approval_template_payload_failed", {
        poNumber: existing.poNumber,
        detail: (withPayload instanceof Error ? withPayload.message : String(withPayload)).slice(0, 300)
      });
      await sendWhatsAppNamedTemplate(phone, templateName, bodyParams, undefined, null, {
        textHeader: existing.vendor.name
      });
    }
  } catch (err) {
    if (await approverSessionOpen(phone)) {
      await sendWhatsAppButtons(phone, { header: existing.vendor.name, body: sessionBody }, buttons);
    } else {
      const detail = err instanceof Error ? err.message : String(err);
      logger.warn("purchase_order_approval_whatsapp_failed", {
        poNumber: existing.poNumber,
        detail: detail.slice(0, 300)
      });
      throw new Error(
        "The Approve and Deny message is still waiting for WhatsApp to approve the template. Press Request approval again in a few minutes."
      );
    }
  }

  await prisma.purchaseOrder.update({
    where: { id },
    data: {
      approvalStatus: "PENDING",
      approvalRequestedAt: new Date()
    }
  });
}

export function isPurchaseOrderReply(replyId: string | null | undefined): boolean {
  return (replyId ?? "").startsWith("po:");
}

/** Plain reply when the approval arrived as a template, outside the button window. */
export async function applyPurchaseOrderTextDecision(phone: string, body: string): Promise<boolean> {
  const word = body.trim().toLowerCase().replace(/[.!]+$/g, "");
  const action =
    word === "approve" || word === "approved"
      ? "approve"
      : word === "update"
        ? "update"
        : word === "deny" || word === "denied"
          ? "deny"
          : null;
  if (!action) return false;
  const approver = await approverPhone();
  if (!last10(phone) || last10(phone) !== last10(approver)) return false;
  const pending = await prisma.purchaseOrder.findFirst({
    where: { approvalStatus: "PENDING" },
    orderBy: { approvalRequestedAt: "desc" },
    select: { id: true }
  });
  if (!pending) return false;
  await applyPurchaseOrderWhatsAppDecision(phone, `po:${action}:${pending.id}`);
  return true;
}

export async function applyPurchaseOrderWhatsAppDecision(phone: string, replyId: string): Promise<void> {
  const [, action, id] = replyId.split(":");
  if (!id || (action !== "approve" && action !== "update" && action !== "deny")) return;
  const approver = await approverPhone();
  if (!last10(phone) || last10(phone) !== last10(approver)) {
    logger.warn("purchase_order_decision_rejected", { reason: "phone_mismatch" });
    return;
  }
  const po = await prisma.purchaseOrder.findUnique({ where: { id }, select: { id: true, poNumber: true, approvalStatus: true } });
  if (!po) {
    await sendWhatsAppText(phone, "That purchase order was not found.");
    return;
  }
  if (po.approvalStatus !== "PENDING") {
    await sendWhatsAppText(phone, `${po.poNumber} is already ${po.approvalStatus.replace(/_/g, " ").toLowerCase()}.`);
    return;
  }
  const next =
    action === "approve" ? "APPROVED" : action === "update" ? "NEEDS_UPDATE" : "DENIED";
  await prisma.purchaseOrder.update({
    where: { id },
    data: { approvalStatus: next, approvalDecidedAt: new Date() }
  });
  const text =
    next === "APPROVED"
      ? `${po.poNumber} is approved. It can now be shared with the vendor.`
      : next === "NEEDS_UPDATE"
        ? `${po.poNumber} needs an update. Say the changes on the phone. The purchase order can be edited and sent for approval again.`
        : `${po.poNumber} is denied.`;
  await sendWhatsAppText(phone, text);
  logger.info("purchase_order_decision", { poNumber: po.poNumber, approvalStatus: next });
}

/** Opens WhatsApp with the latest PDF. Dropshipping skips approval. Warehouse must be approved. */
export async function sharePurchaseOrderWithVendor(id: string, requesterEmail: string): Promise<{ whatsappUrl: string }> {
  if (!canRequestPurchaseApproval(requesterEmail)) {
    throw new Error("Only Shiva, Accounts, Partha, or Arjun can edit or share a purchase order.");
  }
  const po = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { vendor: { select: { name: true, phone: true } } }
  });
  if (!po) throw new Error("Purchase order not found");
  if (po.status === "CANCELLED") throw new Error("This purchase order is cancelled.");
  if (po.fulfillment !== "DROPSHIP" && po.approvalStatus !== "APPROVED") {
    throw new Error("Share after approval.");
  }
  const { poNumber, pdf } = await renderPurchaseOrderPdf(id);
  const key = `purchase-orders/${poNumber}/${Date.now()}.pdf`;
  const stored = await uploadPdf(key, pdf);
  if (!stored) throw new Error("Could not store the purchase order PDF.");
  const link = await presignGetObjectUrl(key);
  const phone = toWhatsAppE164(po.vendor.phone);
  const digits = phone?.replace(/^\+/, "") ?? "";
  const text = `${poNumber}\n${po.vendor.name}\n${link}`;
  const whatsappUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  await prisma.purchaseOrder.update({
    where: { id },
    data: {
      pdfS3Key: key,
      ...(po.status === "DRAFT" ? { status: "SENT" as const } : {})
    }
  });
  return { whatsappUrl };
}
