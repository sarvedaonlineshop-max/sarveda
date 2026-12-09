import { describe, expect, it } from "vitest";

import {
  isPublicCatalogKey,
  rewritePublicMediaInText
} from "../../src/config/public-media-url";
import { normalizeAbsoluteHttpsImageUrl } from "../../src/modules/merchant/googleMerchantFeed";

const CDN = "https://d1y2n2g9ttraha.cloudfront.net";

describe("rewritePublicMediaInText", () => {
  it("sends catalog objects through CloudFront", () => {
    expect(
      rewritePublicMediaInText(
        "https://sarveda-media.s3.amazonaws.com/media/wp/uploads/2026/04/Crystal-bowl-accessories.jpg",
        CDN
      )
    ).toBe(`${CDN}/media/wp/uploads/2026/04/Crystal-bowl-accessories.jpg`);
    expect(
      rewritePublicMediaInText(
        "https://sarveda-media.s3.us-east-1.amazonaws.com/app/app-release.apk",
        CDN
      )
    ).toBe(`${CDN}/app/app-release.apk`);
  });

  it("leaves private keys and signed URLs on S3", () => {
    const invoice = "https://sarveda-media.s3.amazonaws.com/invoices/SRV-1/invoice.pdf";
    expect(rewritePublicMediaInText(invoice, CDN)).toBe(invoice);
    const signed =
      "https://sarveda-media.s3.amazonaws.com/media/enquiries/a.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc";
    expect(rewritePublicMediaInText(signed, CDN)).toBe(signed);
    expect(isPublicCatalogKey("invoices/SRV-1/invoice.pdf")).toBe(false);
    expect(isPublicCatalogKey("products/photo.png")).toBe(false);
  });

  it("rewrites catalog links inside html and leaves the invoice link", () => {
    const html =
      '<img src="https://sarveda-media.s3.amazonaws.com/media/wp/a.jpg"> <a href="https://sarveda-media.s3.amazonaws.com/invoices/x.pdf">pdf</a>';
    const out = rewritePublicMediaInText(html, CDN);
    expect(out).toContain(`${CDN}/media/wp/a.jpg`);
    expect(out).toContain("https://sarveda-media.s3.amazonaws.com/invoices/x.pdf");
  });

  it("points old WordPress upload links and video shortcodes at CloudFront", () => {
    const shortcode =
      '[video width="1080" height="1920" mp4="https://sarveda.com/wp-content/uploads/2025/08/rhythm-course-v1.2.mp4"][/video]';
    expect(rewritePublicMediaInText(shortcode, CDN)).toBe(
      `<video controls playsinline preload="metadata" src="${CDN}/media/wp/uploads/2025/08/rhythm-course-v1.2.mp4"></video>`
    );
  });

  it("does nothing until the CDN base is set", () => {
    const url = "https://sarveda-media.s3.amazonaws.com/media/a.jpg";
    expect(rewritePublicMediaInText(url, "")).toBe(url);
    expect(rewritePublicMediaInText(url, undefined)).toBe(url);
  });
});

describe("merchant image urls", () => {
  it("rewrites stored S3 catalog images and keeps other https hosts", () => {
    expect(
      normalizeAbsoluteHttpsImageUrl("https://sarveda-media.s3.amazonaws.com/media/ocean.jpg", {
        AWS_CLOUDFRONT_URL: CDN
      })
    ).toBe(`${CDN}/media/ocean.jpg`);
    expect(
      normalizeAbsoluteHttpsImageUrl("https://sarveda-media.s3.amazonaws.com/invoices/x.pdf", {
        AWS_CLOUDFRONT_URL: CDN
      })
    ).toBe("https://sarveda-media.s3.amazonaws.com/invoices/x.pdf");
    expect(normalizeAbsoluteHttpsImageUrl("https://cdn.example/a.jpg")).toBe("https://cdn.example/a.jpg");
  });
});
