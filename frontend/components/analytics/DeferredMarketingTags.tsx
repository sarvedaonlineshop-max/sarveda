"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type Props = {
  gtmId?: string;
  metaPixelId?: string;
  ga4Id?: string;
  purchaseGa4Id?: string;
  googleAdsId?: string;
};

type MetaWindow = Window & {
  fbq?: ((...args: unknown[]) => void) & {
    callMethod?: (...args: unknown[]) => void;
    queue?: unknown[];
    push?: unknown;
    loaded?: boolean;
    version?: string;
  };
  _fbq?: unknown;
  __sarvedaMetaPixelId?: string;
};

function injectScript(src: string, id: string) {
  if (document.getElementById(id)) return;
  const s = document.createElement("script");
  s.id = id;
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function injectInline(id: string, code: string) {
  if (document.getElementById(id)) return;
  const s = document.createElement("script");
  s.id = id;
  s.text = code;
  document.head.appendChild(s);
}

function bootGtm(gtmId: string) {
  injectInline(
    "sarveda-gtm-boot",
    `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${gtmId}');`
  );
}

/** Official Meta stub only. Calls queue until fbevents.js loads. */
function installMetaStub() {
  const w = window as MetaWindow;
  if (typeof w.fbq === "function") return;
  injectInline(
    "sarveda-meta-stub",
    "!function(f,n){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[]}(window);"
  );
}

/**
 * Init must run before Purchase is queued. Safe to call before fbevents.js loads;
 * the stub holds init, PageView, and later track calls.
 */
function initMetaPixel(pixelId: string) {
  installMetaStub();
  const w = window as MetaWindow;
  if (w.__sarvedaMetaPixelId === pixelId) return;
  w.__sarvedaMetaPixelId = pixelId;
  w.fbq?.("init", pixelId);
  w.fbq?.("track", "PageView");
}

function loadMetaScript() {
  injectScript("https://connect.facebook.net/en_US/fbevents.js", "sarveda-meta-pixel");
}

function bootGa(ga4Id: string, googleAdsId?: string) {
  injectScript(`https://www.googletagmanager.com/gtag/js?id=${ga4Id}`, "sarveda-ga4-src");
  injectInline(
    "sarveda-ga4-boot",
    `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${ga4Id}',{page_path:window.location.pathname});
${googleAdsId ? `gtag('config','${googleAdsId}');` : ""}`
  );
}

function isPurchasePage(pathname: string | null): boolean {
  return Boolean(pathname?.startsWith("/order/confirmed"));
}

function bootPurchaseTags(ga4Id: string | undefined, googleAdsId: string | undefined) {
  if (ga4Id) bootGa(ga4Id, googleAdsId);
  else if (googleAdsId) bootGa(googleAdsId);
}

/**
 * Meta stub + init run immediately so Purchase can queue with value.
 * fbevents.js stays deferred until interaction, except on the thank-you page
 * where the valued Purchase must leave before the shopper closes the tab.
 * GTM / GA still wait for interaction or the late fallback so lab LCP stays clean.
 * The thank-you page skips GTM: that container fires the Google Ads purchase
 * conversion from the URL alone and sends value 0.
 */
export function DeferredMarketingTags({
  gtmId,
  metaPixelId,
  ga4Id,
  purchaseGa4Id,
  googleAdsId
}: Props) {
  const pathname = usePathname();
  const purchasePage = isPurchasePage(pathname);
  const thankYouGa4Id = purchaseGa4Id || ga4Id;

  useIsomorphicLayoutEffect(() => {
    if (metaPixelId) {
      initMetaPixel(metaPixelId);
      if (purchasePage) loadMetaScript();
    }
    if (purchasePage) bootPurchaseTags(thankYouGa4Id, googleAdsId);
  }, [metaPixelId, purchasePage, thankYouGa4Id, googleAdsId]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let booted = false;

    const run = () => {
      if (cancelled || booted) return;
      booted = true;
      cleanup();
      // GTM's thank-you URL tag sends Google Ads value 0. The site sends the real value instead.
      if (gtmId && !purchasePage) bootGtm(gtmId);
      if (metaPixelId) {
        initMetaPixel(metaPixelId);
        loadMetaScript();
      }
      if (purchasePage) bootPurchaseTags(thankYouGa4Id, googleAdsId);
      else if (ga4Id) bootGa(ga4Id, googleAdsId);
      else if (googleAdsId) bootGa(googleAdsId);
    };

    const onInteract = () => run();

    const cleanup = () => {
      window.removeEventListener("scroll", onInteract);
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      if (timer) clearTimeout(timer);
    };

    if (purchasePage) {
      run();
      return () => {
        cancelled = true;
        cleanup();
      };
    }

    window.addEventListener("scroll", onInteract, { once: true, passive: true });
    window.addEventListener("pointerdown", onInteract, { once: true });
    window.addEventListener("keydown", onInteract, { once: true });
    window.addEventListener("touchstart", onInteract, { once: true, passive: true });
    // Late fallback for users who never interact; keep past typical lab LCP window.
    timer = setTimeout(run, 15000);

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [gtmId, metaPixelId, ga4Id, thankYouGa4Id, googleAdsId, purchasePage]);

  return null;
}
