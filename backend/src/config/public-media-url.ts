/** Public catalog prefixes. Invoices and other private keys stay on S3. */
const PUBLIC_KEY_PREFIXES = ["media/", "app/"] as const;

const S3_HOST =
  /^sarveda-media\.s3(?:\.us-east-1)?\.amazonaws\.com$/i;

export function cdnBaseUrl(raw: string | null | undefined): string | null {
  const cdn = raw?.trim().replace(/\/$/, "");
  return cdn || null;
}

export function isPublicCatalogKey(key: string): boolean {
  const normalized = key.replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) return false;
  return PUBLIC_KEY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function replacementForUrl(url: string, cdn: string): string | null {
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
  if (!isPublicCatalogKey(key)) return null;
  return `${cdn}/${key}${parsed.search}`;
}

function expandVideoShortcode(text: string): string {
  return text.replace(
    /\[video\b[^\]]*?\bmp4="([^"]+)"[^\]]*\](?:\[\/video\])?/gi,
    (full, src: string) => {
      let url: URL;
      try {
        url = new URL(src);
      } catch {
        return full;
      }
      if (url.protocol !== "https:") return full;
      const host = url.hostname.toLowerCase();
      const allowed =
        host.endsWith(".cloudfront.net") ||
        host === "sarveda-media.s3.amazonaws.com" ||
        host === "sarveda-media.s3.us-east-1.amazonaws.com" ||
        host === "sarveda.com" ||
        host === "www.sarveda.com";
      if (!allowed) return full;
      return `<video controls playsinline preload="metadata" src="${url.toString()}"></video>`;
    }
  );
}

/**
 * Rewrite sarveda-media object URLs under media/ and app/ to the CDN.
 * Old WordPress upload links for the same files are rewritten too.
 * Leaves invoices, quotations, and signed S3 URLs untouched.
 */
export function rewritePublicMediaInText(
  text: string,
  rawCdn: string | null | undefined
): string {
  const cdn = cdnBaseUrl(rawCdn);
  if (!cdn) return text;
  const hasS3 = text.includes("sarveda-media.s3.");
  const hasLegacy = text.includes("/wp-content/uploads/");
  const hasShortcode = text.includes("[video");
  if (!hasS3 && !hasLegacy && !hasShortcode) return text;

  let out = text;
  if (hasS3) {
    out = out.replace(
      /https?:\/\/sarveda-media\.s3(?:\.us-east-1)?\.amazonaws\.com\/[^\s"'<>\\]*/gi,
      (match) => {
        const trailing = /[),.;]+$/.exec(match);
        const end = trailing ? match.slice(trailing.index) : "";
        const core = trailing ? match.slice(0, trailing.index) : match;
        return (replacementForUrl(core, cdn) ?? core) + end;
      }
    );
  }
  if (hasLegacy) {
    out = out.replace(
      /https?:\/\/(?:www\.)?sarveda\.com\/wp-content\/uploads\//gi,
      `${cdn}/media/wp/uploads/`
    );
  }
  if (out.includes("[video")) out = expandVideoShortcode(out);
  return out;
}

export function rewritePublicMediaDeep(
  value: unknown,
  rawCdn: string | null | undefined = process.env.AWS_CLOUDFRONT_URL
): unknown {
  if (!cdnBaseUrl(rawCdn)) return value;
  if (typeof value === "string") return rewritePublicMediaInText(value, rawCdn);
  if (Array.isArray(value)) return value.map((item) => rewritePublicMediaDeep(item, rawCdn));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = rewritePublicMediaDeep(item, rawCdn);
    }
    return out;
  }
  return value;
}
