import { Router, type NextFunction, type Request, type Response } from "express";

import { validateBody } from "../../middleware/validate";

import { EVENT_CHECKOUT_MAX_PEOPLE, eventCheckoutSchema, type EventCheckoutBody } from "./event-checkout.schema";
import { createEventCheckout, eventCheckoutOptions } from "./event-checkout.service";

/** Name-and-mobile event registration. Separate from the shop checkout and the cart. */
export const eventCheckoutRoutes = Router();

eventCheckoutRoutes.post("/", validateBody(eventCheckoutSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await createEventCheckout(req, req.body as EventCheckoutBody);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export async function eventCheckoutOptionsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const asked = Number(req.query.people);
    const people = Number.isInteger(asked) ? Math.min(EVENT_CHECKOUT_MAX_PEOPLE, Math.max(1, asked)) : 1;
    const data = await eventCheckoutOptions(String(req.params.slug ?? ""), people);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
