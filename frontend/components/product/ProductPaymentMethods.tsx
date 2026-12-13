/**
 * India checkout uses Razorpay, where EMI is enabled on the merchant account.
 * The bank collects the installments; this label only tells the shopper it is offered.
 */
export function ProductPaymentMethods({ zone }: { zone: string }) {
  if (zone !== "IN") return null;

  const methods = ["Credit cards", "Debit cards", "UPI", "Netbanking", "Wallets"];

  return (
    <div className="rounded-xl border border-[#108967]/20 bg-[#f4faf7] px-3.5 py-3">
      <p className="text-sm font-bold text-[#108967]">EMI available</p>
      <p className="mt-1 text-xs leading-5 text-[#3d4a44]">
        {methods.join(" · ")}
      </p>
    </div>
  );
}
