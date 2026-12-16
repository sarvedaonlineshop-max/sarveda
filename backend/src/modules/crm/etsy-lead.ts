import type { Prisma } from "@prisma/client";

import { prisma } from "../../config/db";
import { logger } from "../../config/logger";
import { nextCrmNumberInTx } from "./crm-number";
import { findOpenLeadByContact } from "./lead.service";

export type EtsyCrmOrder = {
  receiptId: string;
  buyerName: string | null;
  buyerEmail: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  paid: boolean | null;
  status: string | null;
  itemSummary: string;
  totalLabel: string | null;
};

function receiptNote(input: EtsyCrmOrder): string {
  const bits = [
    `Etsy order ${input.receiptId}`,
    input.itemSummary ? input.itemSummary : null,
    input.totalLabel ? `Total ${input.totalLabel}` : null,
    input.paid == null ? null : input.paid ? "Paid" : "Not paid",
    input.status ? input.status : null
  ].filter(Boolean);
  return bits.join(" · ");
}

/** One CRM lead per Etsy buyer, with each receipt recorded once as an activity. */
export async function recordEtsyOrderInCrm(input: EtsyCrmOrder): Promise<"created" | "attached" | "skipped"> {
  const receiptId = input.receiptId.trim();
  if (!receiptId) return "skipped";

  const already = await prisma.crmActivity.findFirst({
    where: { externalProvider: "etsy", externalRef: receiptId },
    select: { id: true }
  });
  if (already) return "skipped";

  const email = input.buyerEmail?.trim().toLowerCase() || null;
  const name = input.buyerName?.trim() || email || `Etsy buyer ${receiptId}`;
  const note = receiptNote(input);
  const open = email ? await findOpenLeadByContact(email, null) : null;

  if (open) {
    const fields =
      open.customFields && typeof open.customFields === "object" && !Array.isArray(open.customFields)
        ? (open.customFields as Record<string, unknown>)
        : {};
    await prisma.$transaction(async (tx) => {
      await tx.crmActivity.create({
        data: {
          type: "SYSTEM",
          subject: "Etsy order",
          body: note,
          leadId: open.id,
          externalProvider: "etsy",
          externalRef: receiptId
        }
      });
      await tx.crmLead.update({
        where: { id: open.id },
        data: {
          source: open.source === "OTHER" || open.source === "WEBSITE" ? "MARKETPLACE" : open.source,
          interestSummary: note.slice(0, 500),
          city: open.city || input.city,
          state: open.state || input.state,
          country: open.country || input.country,
          customFields: {
            ...fields,
            etsyReceiptId: receiptId,
            channel: "ETSY"
          } as Prisma.InputJsonValue
        }
      });
    });
    return "attached";
  }

  await prisma.$transaction(async (tx) => {
    const leadNumber = await nextCrmNumberInTx(tx, "LEAD");
    const lead = await tx.crmLead.create({
      data: {
        leadNumber,
        name,
        email,
        source: "MARKETPLACE",
        status: "NEW",
        city: input.city,
        state: input.state,
        country: input.country || null,
        interestSummary: note.slice(0, 500),
        customFields: {
          auto: "etsy-order",
          etsyReceiptId: receiptId,
          channel: "ETSY"
        } as Prisma.InputJsonValue
      }
    });
    await tx.crmActivity.create({
      data: {
        type: "SYSTEM",
        subject: "Etsy order",
        body: note,
        leadId: lead.id,
        externalProvider: "etsy",
        externalRef: receiptId
      }
    });
  });
  return "created";
}

export async function recordEtsyOrderInCrmSafely(input: EtsyCrmOrder): Promise<void> {
  try {
    const result = await recordEtsyOrderInCrm(input);
    if (result !== "skipped") logger.info("etsy_crm_lead", { receiptId: input.receiptId, result });
  } catch (err) {
    logger.error("etsy_crm_lead_failed", {
      receiptId: input.receiptId,
      err: err instanceof Error ? err.message : String(err)
    });
  }
}
