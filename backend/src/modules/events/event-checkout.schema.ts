import { z } from "zod";

/** Most people one online event booking may cover (same limit as the event page). */
export const EVENT_CHECKOUT_MAX_PEOPLE = 20;

export const eventCheckoutSchema = z
  .object({
    event: z.string().trim().min(1).max(200),
    people: z.number().int().min(1).max(EVENT_CHECKOUT_MAX_PEOPLE),
    name: z.string().trim().min(2, "Please enter your name.").max(120),
    /** Full number with country code, e.g. +919876543210. */
    phone: z
      .string()
      .transform((v) => v.replace(/[\s()-]/g, ""))
      .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Please enter a valid mobile number.")),
    country: z
      .string()
      .length(2)
      .transform((v) => v.toUpperCase()),
    paymentMethod: z.enum(["razorpay", "stripe", "paypal", "venue"]),
    attribution: z.unknown().optional().nullable()
  })
  .superRefine((data, ctx) => {
    const india = data.country === "IN";
    if (india && !/^\+91[6-9]\d{9}$/.test(data.phone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Please enter a valid 10-digit mobile number.",
        path: ["phone"]
      });
    }
    const allowed = india ? ["razorpay", "venue"] : ["stripe", "paypal", "venue"];
    if (!allowed.includes(data.paymentMethod)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "This payment method is not available for your country.",
        path: ["paymentMethod"]
      });
    }
  });

export type EventCheckoutBody = z.infer<typeof eventCheckoutSchema>;
