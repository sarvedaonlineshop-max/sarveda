import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";

import { accountForBusinessId, accountForContextTitle } from "../../src/modules/instagram/instagram-accounts";
import {
  isAllowedInstagramMediaUrl,
  parseInstagramWebhook,
  verifyInstagramSignature
} from "../../src/modules/instagram/instagram-webhook.parse";

describe("verifyInstagramSignature", () => {
  it("accepts Meta's sha256 signature of the raw body", () => {
    const raw = Buffer.from('{"object":"instagram"}');
    const signature = `sha256=${createHmac("sha256", "app-secret").update(raw).digest("hex")}`;
    expect(verifyInstagramSignature(raw, signature, "app-secret")).toBe(true);
  });

  it("rejects a missing or wrong signature", () => {
    const raw = Buffer.from("{}");
    expect(verifyInstagramSignature(raw, undefined, "app-secret")).toBe(false);
    expect(verifyInstagramSignature(raw, "sha256=deadbeef", "app-secret")).toBe(false);
  });
});

describe("isAllowedInstagramMediaUrl", () => {
  it("allows Meta CDN hosts and rejects other hosts", () => {
    expect(isAllowedInstagramMediaUrl("https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1")).toBe(true);
    expect(isAllowedInstagramMediaUrl("https://scontent.cdninstagram.com/v/photo.jpg")).toBe(true);
    expect(isAllowedInstagramMediaUrl("http://lookaside.fbsbx.com/a.jpg")).toBe(false);
    expect(isAllowedInstagramMediaUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedInstagramMediaUrl("https://evil.example/lookaside.fbsbx.com")).toBe(false);
  });
});

describe("parseInstagramWebhook", () => {
  it("keeps a customer text DM and drops our own echo", () => {
    const events = parseInstagramWebhook({
      object: "instagram",
      entry: [
        {
          messaging: [
            {
              sender: { id: "customer-1" },
              message: { mid: "m1", text: "Do you ship to the UK?" }
            },
            {
              sender: { id: "page" },
              message: { mid: "m2", text: "Yes", is_echo: true }
            }
          ]
        }
      ]
    });
    expect(events).toEqual([
      {
        mid: "m1",
        senderId: "customer-1",
        businessId: "",
        text: "Do you ship to the UK?",
        attachments: []
      }
    ]);
  });

  it("records which Instagram account received the DM", () => {
    const events = parseInstagramWebhook({
      object: "instagram",
      entry: [
        {
          id: "17841467620649893",
          messaging: [
            {
              sender: { id: "customer-9" },
              recipient: { id: "17841467620649893" },
              message: { mid: "m9", text: "Hi" }
            }
          ]
        }
      ]
    });
    expect(events[0]?.businessId).toBe("17841467620649893");
    expect(events[0]?.senderId).toBe("customer-9");
  });

  it("keeps an image only when the URL is on Meta's CDN", () => {
    const events = parseInstagramWebhook({
      object: "instagram",
      entry: [
        {
          messaging: [
            {
              sender: { id: "customer-1" },
              message: {
                mid: "m3",
                attachments: [
                  { type: "image", payload: { url: "https://lookaside.fbsbx.com/ig.jpg" } },
                  { type: "image", payload: { url: "https://evil.example/ig.jpg" } }
                ]
              }
            }
          ]
        }
      ]
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.attachments).toEqual([
      { type: "image", url: "https://lookaside.fbsbx.com/ig.jpg" }
    ]);
    expect(events[0]?.text).toBe("[image]");
    expect(events[0]?.businessId).toBe("");
  });
});

describe("instagram account routing", () => {
  const previous = {
    INSTAGRAM_PAGE_ACCESS_TOKEN: process.env.INSTAGRAM_PAGE_ACCESS_TOKEN,
    INSTAGRAM_IG_USER_ID: process.env.INSTAGRAM_IG_USER_ID,
    INSTAGRAM_ACCOUNT_USERNAME: process.env.INSTAGRAM_ACCOUNT_USERNAME,
    INSTAGRAM_SHAALA_WEBHOOK_IDS: process.env.INSTAGRAM_SHAALA_WEBHOOK_IDS,
    INSTAGRAM_LIFE_ACCESS_TOKEN: process.env.INSTAGRAM_LIFE_ACCESS_TOKEN,
    INSTAGRAM_LIFE_USER_ID: process.env.INSTAGRAM_LIFE_USER_ID,
    INSTAGRAM_LIFE_USERNAME: process.env.INSTAGRAM_LIFE_USERNAME,
    INSTAGRAM_LIFE_WEBHOOK_IDS: process.env.INSTAGRAM_LIFE_WEBHOOK_IDS
  };

  function restoreEnv(): void {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  it("sends a reply with the account that received the message", () => {
    process.env.INSTAGRAM_PAGE_ACCESS_TOKEN = "IGAAshaala";
    process.env.INSTAGRAM_IG_USER_ID = "shaala-send";
    process.env.INSTAGRAM_ACCOUNT_USERNAME = "sarveda.shaala";
    process.env.INSTAGRAM_SHAALA_WEBHOOK_IDS = "shaala-hook";
    process.env.INSTAGRAM_LIFE_ACCESS_TOKEN = "IGAAlife";
    process.env.INSTAGRAM_LIFE_USER_ID = "life-send";
    process.env.INSTAGRAM_LIFE_USERNAME = "sarveda_life";
    process.env.INSTAGRAM_LIFE_WEBHOOK_IDS = "life-hook";

    try {
      expect(accountForBusinessId("life-hook")?.sendUserId).toBe("life-send");
      expect(accountForBusinessId("shaala-hook")?.username).toBe("sarveda.shaala");
      expect(accountForContextTitle("Instagram · @sarveda_life")?.token).toBe("IGAAlife");
      expect(accountForContextTitle(null)?.username).toBe("sarveda.shaala");
      expect(accountForContextTitle("Instagram · 999")).toBeUndefined();
    } finally {
      restoreEnv();
    }
  });
});
