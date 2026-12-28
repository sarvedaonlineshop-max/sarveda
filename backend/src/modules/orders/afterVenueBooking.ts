import { clearCartForOrder } from "../cart/cart.service";
import { notifyEventRegistration } from "../notifications/email";
import { fulfillDigitalPurchases } from "./fulfillDigitalPurchases";

/**
 * Confirm a pay-at-venue booking. Unlike afterOrderPaid this raises no invoice and
 * posts no sale: that happens when staff mark the money as collected.
 */
export async function afterVenueBooking(orderId: string): Promise<void> {
  await clearCartForOrder(orderId);
  await fulfillDigitalPurchases(orderId);
  notifyEventRegistration(orderId);
}
