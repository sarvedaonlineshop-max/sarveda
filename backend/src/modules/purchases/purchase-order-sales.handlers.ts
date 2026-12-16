import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { loadPurchaseOrderSalesFlow, salesFlowLinkForPurchaseOrder } from "./purchase-order-sales.service";
import { verifyPurchaseOrderSales } from "./purchase-order-sales.logic";
import { isPurchasesModuleEnabled, PURCHASES_MODULE_DISABLED_MESSAGE } from "./purchases-flag";

const idSchema = z.string().uuid();
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function purchaseOrderSalesLinkHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const id = idSchema.parse(req.params.id);
    const link = await salesFlowLinkForPurchaseOrder(id);
    res.json({ success: true, data: link });
  } catch (err) {
    if (err instanceof Error && err.message === "Purchase order not found") {
      res.status(404).json({ success: false, error: err.message, code: "NOT_FOUND" });
      return;
    }
    next(err);
  }
}

/** Opened from the approval WhatsApp link. The signature is the only access check. */
export async function purchaseOrderSalesFlowHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!isPurchasesModuleEnabled()) {
      res.status(403).json({ success: false, error: PURCHASES_MODULE_DISABLED_MESSAGE, code: "PURCHASES_MODULE_DISABLED" });
      return;
    }
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(404).json({ success: false, error: "Purchase order not found", code: "NOT_FOUND" });
      return;
    }
    const exp = typeof req.query.e === "string" ? req.query.e : "";
    const sig = typeof req.query.s === "string" ? req.query.s : "";
    if (!verifyPurchaseOrderSales(id.data, exp, sig)) {
      res.status(403).json({ success: false, error: "This sales link is not valid.", code: "FORBIDDEN" });
      return;
    }
    const from = typeof req.query.from === "string" && daySchema.safeParse(req.query.from).success ? req.query.from : undefined;
    const to = typeof req.query.to === "string" && daySchema.safeParse(req.query.to).success ? req.query.to : undefined;
    const data = await loadPurchaseOrderSalesFlow(id.data, from, to);
    res.json({ success: true, data });
  } catch (err) {
    if (err instanceof Error && /date|range/i.test(err.message)) {
      res.status(400).json({ success: false, error: err.message, code: "VALIDATION_ERROR" });
      return;
    }
    if (err instanceof Error && err.message === "Purchase order not found") {
      res.status(404).json({ success: false, error: err.message, code: "NOT_FOUND" });
      return;
    }
    next(err);
  }
}
