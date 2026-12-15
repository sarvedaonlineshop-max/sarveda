export type InstagramAccount = {
  username: string;
  token: string;
  /** Id used to send: graph.instagram.com/me `id`. */
  sendUserId: string;
  /** Ids Meta puts on webhook entry.id / recipient.id for this account. */
  webhookIds: string[];
};

function cleanUsername(raw: string | undefined, fallback: string): string {
  const name = (raw || fallback).trim().replace(/^@/, "");
  return name || fallback;
}

function idList(raw: string | undefined): string[] {
  return (raw || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function unique(ids: string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}

/** Connected professional accounts. Shaala stays on the original env keys. */
export function instagramAccounts(): InstagramAccount[] {
  const accounts: InstagramAccount[] = [];
  const shaalaToken =
    process.env.INSTAGRAM_PAGE_ACCESS_TOKEN?.trim() ||
    process.env.INSTAGRAM_SHAALA_ACCESS_TOKEN?.trim() ||
    "";
  const shaalaSend =
    process.env.INSTAGRAM_IG_USER_ID?.trim() || process.env.INSTAGRAM_SHAALA_USER_ID?.trim() || "";
  if (shaalaToken && shaalaSend) {
    accounts.push({
      username: cleanUsername(process.env.INSTAGRAM_ACCOUNT_USERNAME, "sarveda.shaala"),
      token: shaalaToken,
      sendUserId: shaalaSend,
      webhookIds: unique([shaalaSend, ...idList(process.env.INSTAGRAM_SHAALA_WEBHOOK_IDS)])
    });
  }

  const lifeToken = process.env.INSTAGRAM_LIFE_ACCESS_TOKEN?.trim() || "";
  const lifeSend = process.env.INSTAGRAM_LIFE_USER_ID?.trim() || "";
  if (lifeToken && lifeSend) {
    accounts.push({
      username: cleanUsername(process.env.INSTAGRAM_LIFE_USERNAME, "sarveda_life"),
      token: lifeToken,
      sendUserId: lifeSend,
      webhookIds: unique([lifeSend, ...idList(process.env.INSTAGRAM_LIFE_WEBHOOK_IDS)])
    });
  }
  return accounts;
}

export function instagramAccountLabel(username: string): string {
  return `Instagram · @${username.replace(/^@/, "")}`;
}

export function accountForBusinessId(businessId: string | undefined): InstagramAccount | undefined {
  const id = businessId?.trim();
  if (!id) return undefined;
  return instagramAccounts().find((account) => account.webhookIds.includes(id));
}

/**
 * Pick the token for an admin reply.
 * A blank title is a shaala chat from before account labels existed.
 * An Instagram title that names neither account is left unmatched so we do not reply from the wrong profile.
 */
export function accountForContextTitle(contextTitle: string | null | undefined): InstagramAccount | undefined {
  const accounts = instagramAccounts();
  const title = (contextTitle || "").trim().toLowerCase();
  if (title) {
    const hit = accounts.find((account) => title.includes(`@${account.username.toLowerCase()}`));
    if (hit) return hit;
    if (title.startsWith("instagram")) return undefined;
  }
  return (
    accounts.find((account) => account.username.toLowerCase() === "sarveda.shaala") ||
    (accounts.length === 1 ? accounts[0] : undefined)
  );
}

export function graphBaseForToken(token: string, version: string): string {
  const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
  return `https://${host}/${version}`;
}
