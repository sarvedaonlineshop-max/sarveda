"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { SlideDrawer } from "@/components/ui/SlideDrawer";
import { cartLineKey, cartRemove, cartUpdate, type CartApiItem } from "@/lib/cart-api";
import { resolveMediaUrl } from "@/lib/media-cdn";
import { formatCartLineMoney, formatCartMoney } from "@/lib/money";

import { useCartData } from "./CartProvider";

type Props = {
  open: boolean;
  onClose: () => void;
};

function lineHref(line: CartApiItem): string {
  if (line.isDigital || line.digitalOfferId) {
    if (line.variantLabel === "Event") return `/event/${line.productSlug}`;
    return `/course/${line.productSlug}`;
  }
  return `/product/${line.productSlug}`;
}

export function CartDrawer({ open, onClose }: Props) {
  const { items, subtotalInPaise, itemCount, refreshCart, currency, pricingMessage } = useCartData();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    if (open) {
      window.addEventListener("keydown", onKey);
    }
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const setQty = async (line: CartApiItem, quantity: number) => {
    const key = cartLineKey(line);
    setBusy(key);
    try {
      await cartUpdate(line, quantity);
      await refreshCart();
    } catch (error) {
      console.error(error);
      await refreshCart();
    } finally {
      setBusy(null);
    }
  };

  const remove = async (line: CartApiItem) => {
    const key = cartLineKey(line);
    setBusy(key);
    try {
      await cartRemove(line);
      await refreshCart();
    } catch (error) {
      console.error(error);
      await refreshCart();
    } finally {
      setBusy(null);
    }
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      side="right"
      title="Your cart"
      subtitle={`${itemCount} ${itemCount === 1 ? "item" : "items"} · Synced with Sarveda`}
      ariaLabel="Shopping cart"
      footer={
        items.length > 0 ? (
          <div className="px-4 py-5">
            <div className="flex items-center justify-between text-sm text-stone-600">
              <span>Subtotal</span>
              <span className="font-serif text-xl font-semibold text-amber-800">
                {pricingMessage ? "—" : formatCartMoney(subtotalInPaise, currency)}
              </span>
            </div>
            {pricingMessage ? (
              <p className="mt-2 text-xs leading-snug text-amber-900">{pricingMessage}</p>
            ) : (
            <>
            <p className="mt-1 text-xs text-stone-500">
              {currency === "INR" ? "GST included · Shipping calculated at checkout" : "Taxes included · Shipping calculated at checkout"}
            </p>
            <Link
              href="/checkout"
              onClick={onClose}
              className="mt-5 flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-[#108967] py-3.5 text-center text-base font-semibold tracking-wide text-white shadow-lg transition-colors hover:bg-[#0d6f54]"
            >
              Proceed to checkout
            </Link>
            </>
            )}
            <Link
              href="/cart"
              onClick={onClose}
              className="mt-3 flex min-h-[48px] w-full items-center justify-center text-sm font-medium text-stone-600 underline-offset-2 hover:text-amber-800 hover:underline"
            >
              View full cart
            </Link>
          </div>
        ) : undefined
      }
    >
      <div className="px-4 py-4">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-stone-500">Your cart is empty.</p>
            <Link
              href="/store"
              onClick={onClose}
              className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#108967] px-8 font-semibold text-white transition-colors hover:bg-[#0d6f54]"
            >
              Continue shopping
            </Link>
          </div>
        ) : (
          <ul className="space-y-3 md:space-y-4">
            {items.map((line) => {
              const key = cartLineKey(line);
              const href = lineHref(line);
              return (
              <li
                key={key}
                className="flex gap-3 rounded-none border-b border-stone-200 bg-white p-3 md:rounded-2xl md:border md:border-stone-100 md:shadow-sm"
              >
                <Link
                  href={href}
                  onClick={onClose}
                  className="relative h-24 w-24 flex-shrink-0 overflow-hidden rounded-xl bg-stone-100"
                >
                  {line.primaryImageUrl ? (
                    <Image
                      src={resolveMediaUrl(line.primaryImageUrl) ?? line.primaryImageUrl}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="96px"
                      unoptimized
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-stone-400">No image</div>
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    href={href}
                    onClick={onClose}
                    className="font-sans font-medium leading-snug text-stone-900 hover:text-amber-800"
                  >
                    {line.productName}
                  </Link>
                  {line.variantLabel ? <p className="mt-0.5 text-xs text-stone-500">{line.variantLabel}</p> : null}
                  <p className="mt-1 text-sm font-semibold text-amber-800">
                    {formatCartLineMoney(line, currency)}
                    <span className="font-normal text-stone-400"> / unit</span>
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {(line.isDigital || line.digitalOfferId) && line.variantLabel !== "Event" ? null : (
                    <div className="flex items-center rounded-xl border border-stone-200 bg-stone-50">
                      <button
                        type="button"
                        disabled={!!busy}
                        className="flex h-11 min-w-[44px] items-center justify-center text-lg text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                        aria-label="Decrease quantity"
                        onClick={() => {
                          if (line.variantLabel === "Event" && line.quantity <= 1) return;
                          void setQty(line, line.quantity - 1);
                        }}
                      >
                        −
                      </button>
                      <span className="min-w-[2rem] text-center text-sm font-medium tabular-nums text-stone-900">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={
                          !!busy ||
                          (!line.dropShipEnabled &&
                            line.maxQuantity != null &&
                            line.quantity >= line.maxQuantity)
                        }
                        className="flex h-11 min-w-[44px] items-center justify-center text-lg text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                        aria-label="Increase quantity"
                        onClick={() => void setQty(line, line.quantity + 1)}
                      >
                        +
                      </button>
                    </div>
                    )}
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void remove(line)}
                      className="min-h-[44px] px-2 text-sm font-medium text-stone-500 underline-offset-2 hover:text-stone-900 hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </div>
    </SlideDrawer>
  );
}
