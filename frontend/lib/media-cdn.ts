/** Theme-relative path under sarveda.com/wp-content/themes/sarveda/assets/img/ */
export function corporateThemeAsset(relativePath: string): string {
  const rel = relativePath.replace(/^\//, "");
  const cdn = process.env.NEXT_PUBLIC_MEDIA_CDN_URL?.replace(/\/$/, "");
  if (cdn) {
    return `${cdn}/media/corporate/${rel}`;
  }
  return `https://sarveda.com/wp-content/themes/sarveda/assets/img/${rel}`;
}

const WP_UPLOADS_RE = /^https?:\/\/(?:www\.)?sarveda\.com\/wp-content\/uploads\//i;
const S3_HOST = /^sarveda-media\.s3(?:\.us-east-1)?\.amazonaws\.com$/i;

function mediaCdnBase(): string | null {
  const cdn = process.env.NEXT_PUBLIC_MEDIA_CDN_URL?.trim().replace(/\/$/, "");
  return cdn || null;
}

/** Catalog files only. Private keys such as invoices stay on the original URL. */
function rewriteCatalogS3Url(url: string, cdn: string): string | null {
  if (url.includes("X-Amz-Algorithm") || url.includes("X-Amz-Signature")) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!S3_HOST.test(parsed.hostname)) return null;
  let key = parsed.pathname.replace(/^\/+/, "");
  try {
    key = decodeURIComponent(key);
  } catch {
    return null;
  }
  if (key.includes("..") || (!key.startsWith("media/") && !key.startsWith("app/"))) return null;
  return `${cdn}/${key}${parsed.search}`;
}

/**
 * After DNS cutover, `sarveda.com/wp-content/uploads/...` no longer hits WordPress.
 * Route those through Express (`/api/media/legacy-uploads/...`) which serves S3 or DO.
 * Public catalog objects on sarveda-media are served from CloudFront when configured.
 */
export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  const trimmed = url.trim();
  if (WP_UPLOADS_RE.test(trimmed)) {
    const rel = trimmed.replace(WP_UPLOADS_RE, "");
    const cdn = mediaCdnBase();
    if (cdn && !cdn.includes("sarveda-media.s3.")) {
      return `${cdn}/media/wp/uploads/${rel}`;
    }
    return `/api/media/legacy-uploads/${rel}`;
  }
  const cdn = mediaCdnBase();
  if (!cdn) return trimmed;
  if (trimmed.startsWith(cdn)) return trimmed;
  return rewriteCatalogS3Url(trimmed, cdn) ?? trimmed;
}
