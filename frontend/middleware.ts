import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { ZONE_COOKIE, countryToZone, isValidZone } from "@/lib/currency";
import {
  canonicalPublicPath,
  eventSlugFromPathname,
  listCachedEventPublicPaths,
  publicPathForEventSlug,
  topLevelSegment
} from "@/lib/event-public-redirect";
import { detectCountryFromHeaders } from "@/lib/geo-zone";
import { resolveNestedCategoryRedirect } from "@/lib/legacy-woo-category-url";
import { resolveCoursePathToRedirect } from "@/lib/legacy-course-url";
import {
  resolveProductPathToRedirect,
  resolveStorePathToProductRedirect
} from "@/lib/legacy-woo-product-url";

const ZONE_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const AUTH_COOKIE = "sarveda_auth";
const MAINT_BYPASS_COOKIE = "sarveda_maint_bypass";

function isMaintenanceModeEnabled(): boolean {
  const value = process.env.MAINTENANCE_MODE?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function maintenanceBypassSecret(): string | null {
  const secret = process.env.MAINTENANCE_BYPASS_SECRET?.trim();
  return secret || null;
}

function hasMaintenanceBypass(request: NextRequest): boolean {
  const secret = maintenanceBypassSecret();
  if (!secret) return false;
  if (request.cookies.get(MAINT_BYPASS_COOKIE)?.value === secret) return true;
  if (request.nextUrl.searchParams.get("maint_bypass") === secret) return true;
  return false;
}

function maintenanceHtmlResponse(): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>Sarveda — maintenance</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
      background:
        radial-gradient(ellipse at 20% 10%, rgba(212, 175, 55, 0.18), transparent 45%),
        radial-gradient(ellipse at 80% 90%, rgba(26, 77, 54, 0.12), transparent 50%),
        linear-gradient(165deg, #fbf8f1 0%, #eef5ef 55%, #e4efe8 100%);
      color: #1f3d2f;
    }
    main {
      width: min(92vw, 28rem);
      padding: 2.25rem 1.75rem 2rem;
      text-align: center;
      background: rgba(255, 255, 255, 0.72);
      border: 1px solid rgba(31, 61, 47, 0.08);
      border-radius: 1.25rem;
      box-shadow: 0 18px 50px rgba(16, 32, 26, 0.08);
      backdrop-filter: blur(8px);
    }
    .logo {
      display: block;
      width: min(72vw, 240px);
      height: auto;
      margin: 0 auto 1.35rem;
    }
    .emoji-row {
      font-size: 1.55rem;
      letter-spacing: 0.35rem;
      margin: 0 0 1rem;
      line-height: 1;
    }
    p {
      font-size: 1.05rem;
      line-height: 1.65;
      margin: 0 0 0.85rem;
      color: #3a5548;
    }
    p:last-child { margin-bottom: 0; }
    .window {
      font-weight: 600;
      color: #1a4d36;
    }
  </style>
</head>
<body>
  <main>
    <img
      class="logo"
      src="/images/brand/sarveda-logo.svg"
      width="426"
      height="144"
      alt="Sarveda"
    />
    <p class="emoji-row" aria-hidden="true">🛠️ ⏳ 🙏</p>
    <p class="window">The website is under maintenance from 14 September, 7:00&nbsp;PM to 15 September, 6:00&nbsp;AM IST.</p>
    <p>Kindly bear with us. Thank you for your patience.</p>
  </main>
</body>
</html>`;
  return new NextResponse(html, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Retry-After": "3600"
    }
  });
}

const PUBLIC_HOSTS = new Set([
  "sarveda.com",
  "www.sarveda.com",
  "sarveda-demo.xyz",
  "www.sarveda-demo.xyz",
  "localhost",
  "127.0.0.1"
]);

/**
 * Browser-facing origin. `request.nextUrl` is the internal Next listener
 * (localhost:3000) behind nginx, so cloning it sends logged-in admins off the public site.
 */
function publicOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = forwardedHost || request.headers.get("host")?.trim() || "";
  const hostname = hostHeader.split(":")[0]?.toLowerCase() ?? "";
  if (!PUBLIC_HOSTS.has(hostname)) return "https://sarveda.com";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = proto === "http" || proto === "https" ? proto : hostname === "localhost" || hostname === "127.0.0.1" ? "http" : "https";
  const host =
    hostname === "localhost" || hostname === "127.0.0.1" ? hostHeader : hostname;
  return `${protocol}://${host}`;
}

function detectCountryCode(request: NextRequest): string | null {
  const geoCountry = request.geo?.country?.trim();
  if (geoCountry) return geoCountry.toUpperCase();
  return detectCountryFromHeaders(request.headers);
}

const REDIRECT_CACHE_RESET = "sarveda_rr1";
/** Stop clearing caches after this. One pass is enough to drop the stuck rainstick jump. */
const REDIRECT_CACHE_RESET_UNTIL = Date.UTC(2026, 9, 30);

function forgetStaleRedirect(request: NextRequest, response: NextResponse) {
  if (Date.now() > REDIRECT_CACHE_RESET_UNTIL) return;
  if (request.cookies.get(REDIRECT_CACHE_RESET)?.value === "1") return;
  const dest = request.headers.get("sec-fetch-dest");
  const accept = request.headers.get("accept") ?? "";
  const isDocument = dest === "document" || (!dest && accept.includes("text/html"));
  if (!isDocument) return;
  response.headers.set("Clear-Site-Data", '"cache"');
  response.cookies.set({
    name: REDIRECT_CACHE_RESET,
    value: "1",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

function ensurePricingZoneCookie(request: NextRequest, response: NextResponse): void {
  const existing = request.cookies.get(ZONE_COOKIE)?.value;
  const isLoggedIn = Boolean(request.cookies.get(AUTH_COOKIE)?.value);

  const country = detectCountryCode(request);
  if (!country) return;

  const zone = countryToZone(country);

  // Logged-in shoppers: refresh zone from current geo on each visit.
  // Guests: set once on first visit (sticky 30 days).
  const shouldSet = isLoggedIn || !isValidZone(existing);
  if (!shouldSet) return;
  if (isValidZone(existing) && existing === zone) return;

  response.cookies.set({
    name: ZONE_COOKIE,
    value: zone,
    path: "/",
    maxAge: ZONE_COOKIE_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

/** Preserve WooCommerce category URLs: /shop?category=slug → /product-category/slug */
export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (pathname.startsWith("/admin/crm/") && pathname !== "/admin/crm") {
    return NextResponse.redirect(new URL("/admin/crm", request.url));
  }

  // Staging domain retired — permanent redirect to live apex (also in next.config).
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase() ?? "";
  if (host === "sarveda-demo.xyz" || host === "www.sarveda-demo.xyz") {
    const target = new URL(
      `${pathname}${request.nextUrl.search}`,
      "https://sarveda.com"
    );
    return NextResponse.redirect(target, 308);
  }

  // Cutover / ops: temporary public maintenance (admin + /api stay open via matcher).
  // /login stays open so staff can re-auth into /admin during the window.
  if (
    isMaintenanceModeEnabled() &&
    pathname !== "/login" &&
    !pathname.startsWith("/login/")
  ) {
    if (!hasMaintenanceBypass(request)) {
      return maintenanceHtmlResponse();
    }
    const secret = maintenanceBypassSecret();
    if (secret && request.nextUrl.searchParams.get("maint_bypass") === secret) {
      const clean = new URL(request.nextUrl.pathname + request.nextUrl.search, publicOrigin(request));
      clean.searchParams.delete("maint_bypass");
      const redirect = NextResponse.redirect(clean);
      redirect.cookies.set({
        name: MAINT_BYPASS_COOKIE,
        value: secret,
        path: "/",
        maxAge: 60 * 60 * 12,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        httpOnly: true
      });
      return redirect;
    }
  }

  // Zoho API: always pass through to Next rewrites / route handlers (no edge auth).
  if (pathname === "/api/zoho" || pathname.startsWith("/api/zoho/")) {
    return NextResponse.next();
  }

  if (pathname === "/shop" || pathname === "/shop/") {
    const category = searchParams.get("category")?.trim();
    if (category) {
      const target = new URL(`/product-category/${encodeURIComponent(category)}`, publicOrigin(request));
      const page = searchParams.get("page");
      if (page && page !== "1") target.searchParams.set("page", page);
      const redirect = NextResponse.redirect(target, 301);
      ensurePricingZoneCookie(request, redirect);
      return redirect;
    }
  }

  // Old Woo permalinks: /product/{renamed-slug} → 301 /product/{current-slug}
  if (pathname.startsWith("/product/")) {
    const redirectPath = resolveProductPathToRedirect(pathname, searchParams);
    if (redirectPath) {
      const target = new URL(redirectPath, publicOrigin(request));
      const temporary = redirectPath.startsWith("/product/new-bamboo-rainstick");
      const redirect = NextResponse.redirect(target, temporary ? 302 : 301);
      ensurePricingZoneCookie(request, redirect);
      forgetStaleRedirect(request, redirect);
      return redirect;
    }
  }

  // Legacy Woo / Google Merchant PDPs: /store/.../{leaf}/ → 301 /product/{slug}
  // /store and /store/ stay as listing aliases (next.config rewrite → /shop).
  if (pathname === "/store" || pathname === "/store/") {
    const response = NextResponse.next();
    ensurePricingZoneCookie(request, response);
    return response;
  }
  if (pathname.startsWith("/store/")) {
    const redirectPath = resolveStorePathToProductRedirect(pathname, searchParams);
    if (redirectPath) {
      // Always internal /product/... — never absolute external hosts.
      const target = new URL(redirectPath, publicOrigin(request));
      const temporary = redirectPath.startsWith("/product/new-bamboo-rainstick");
      const redirect = NextResponse.redirect(target, temporary ? 302 : 301);
      ensurePricingZoneCookie(request, redirect);
      forgetStaleRedirect(request, redirect);
      return redirect;
    }
    // Unresolved deep /store paths: pass through (rewrite may 404). Do not send to /.
  }

  // Old blog and category pagers have no page route. Send them to the live index.
  if (/^\/insights\/page\/\d+\/?$/.test(pathname)) {
    const target = new URL("/insights", publicOrigin(request));
    const redirect = NextResponse.redirect(target, 301);
    ensurePricingZoneCookie(request, redirect);
    return redirect;
  }
  const categoryPager = /^\/product-category\/([a-z0-9-]+)\/page\/\d+\/?$/.exec(pathname);
  if (categoryPager?.[1]) {
    const target = new URL(`/product-category/${categoryPager[1]}`, publicOrigin(request));
    const redirect = NextResponse.redirect(target, 301);
    ensurePricingZoneCookie(request, redirect);
    return redirect;
  }

  // Historical Woo nested categories: /product-category/{parent}/{child}/ → 301 /product-category/{child}
  // Only audited pairs with verified native leaf slugs (see legacy-woo-category-url.ts).
  if (pathname.startsWith("/product-category/")) {
    const redirectPath = resolveNestedCategoryRedirect(pathname, searchParams);
    if (redirectPath) {
      const target = new URL(redirectPath, publicOrigin(request));
      const redirect = NextResponse.redirect(target, 301);
      ensurePricingZoneCookie(request, redirect);
      return redirect;
    }
  }

  if (pathname.startsWith("/course/")) {
    const redirectPath = resolveCoursePathToRedirect(pathname, searchParams);
    if (redirectPath) {
      const target = new URL(redirectPath, publicOrigin(request));
      const redirect = NextResponse.redirect(target, 301);
      ensurePricingZoneCookie(request, redirect);
      return redirect;
    }
  }

  // Event vanity URLs: /event/{slug} and wrong-case /newyear2027 → /NewYear2027.
  // Page-level permanentRedirect can cache a 308 without Location; middleware sets it.
  const eventSlug = eventSlugFromPathname(pathname);
  if (eventSlug) {
    const publicPath = await publicPathForEventSlug(eventSlug);
    if (publicPath) {
      const target = new URL(`/${publicPath}${request.nextUrl.search}`, publicOrigin(request));
      const redirect = NextResponse.redirect(target, 308);
      ensurePricingZoneCookie(request, redirect);
      return redirect;
    }
  }
  const vanitySegment = topLevelSegment(pathname);
  if (vanitySegment) {
    const canonical = canonicalPublicPath(vanitySegment, await listCachedEventPublicPaths());
    if (canonical) {
      const target = new URL(`/${canonical}${request.nextUrl.search}`, publicOrigin(request));
      const redirect = NextResponse.redirect(target, 308);
      ensurePricingZoneCookie(request, redirect);
      return redirect;
    }
  }

  const response = NextResponse.next();
  ensurePricingZoneCookie(request, response);
  forgetStaleRedirect(request, response);
  return response;
}

export const config = {
  matcher: [
    "/api/zoho/:path*",
    "/shop",
    /*
     * Storefront pages (skip api, admin, static assets).
     * Sets `sarveda_zone` from Vercel/Cloudflare geo on first visit.
     */
    "/((?!api|admin|_next/static|_next/image|favicon.ico|sw.js|manifest.json|robots.txt|sitemap.xml|.*\\..*).*)"
  ]
};
