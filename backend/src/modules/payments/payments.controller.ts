import type { NextFunction, Request, Response } from "express";

import { clearCartAfterGatewayPayment } from "../cart/cart.service";
import { capturePayPalOrder } from "./paypal";
import { verifyPayment } from "./razorpay";
import { completePaidOrder } from "./razorpay.verify";
import type { RazorpayVerifyBody } from "./payments.routes";

type PayErr = Error & { statusCode?: number; code?: string; userMessage?: string };

export async function verifyRazorpay(req: Request, res: Response, next: NextFunction) {
  try {
    const body = req.body as RazorpayVerifyBody;
    try {
      verifyPayment(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature);
    } catch (e) {
      const err = e as PayErr;
      res.status(err.statusCode ?? 400).json({
        success: false,
        error: err.userMessage ?? err.message,
        code: err.code ?? "VERIFY_FAILED"
      });
      return;
    }

    const { orderNumber } = await completePaidOrder(body.razorpay_order_id, body.razorpay_payment_id);
    await clearCartAfterGatewayPayment(req, { orderNumber });

    res.json({
      success: true,
      data: { orderNumber }
    });
  } catch (err) {
    next(err);
  }
}

export async function verifySupplementaryRazorpay(req: Request, res: Response, next: NextFunction) {
  try {
    const body = req.body as RazorpayVerifyBody;
    try {
      verifyPayment(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature);
    } catch (e) {
      const err = e as PayErr;
      res.status(err.statusCode ?? 400).json({
        success: false,
        error: err.userMessage ?? err.message,
        code: err.code ?? "VERIFY_FAILED"
      });
      return;
    }

    const { verifyRazorpaySupplementaryPayment } = await import("./supplementary-payment.service");
    const result = await verifyRazorpaySupplementaryPayment({
      razorpayOrderId: body.razorpay_order_id,
      razorpayPaymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function capturePayPal(req: Request, res: Response, next: NextFunction) {
  try {
    const paypalOrderId =
      typeof req.body?.paypalOrderId === "string" ? req.body.paypalOrderId.trim() : "";
    if (!paypalOrderId) {
      res.status(400).json({
        success: false,
        error: "paypalOrderId is required",
        code: "BAD_REQUEST"
      });
      return;
    }
    const result = await capturePayPalOrder(paypalOrderId);
    const { orderId, ...data } = result;
    const cleared =
      (result.captured || result.pending) && orderId
        ? await clearCartAfterGatewayPayment(req, { id: orderId })
        : null;
    res.json({ success: true, data: { ...data, eventCheckout: cleared?.eventCheckout ?? false } });
  } catch (err) {
    next(err);
  }
}
