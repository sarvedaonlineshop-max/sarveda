import * as admin from "firebase-admin";

import { prisma } from "./db";
import { logger } from "./logger";

let initialized = false;
let credentialMode: "service_account" | "application_default" | "missing" =
  "missing";

function buildCredential(): admin.credential.Credential | null {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    credentialMode = "service_account";
    return admin.credential.cert({
      projectId,
      clientEmail,
      privateKey
    });
  }

  // Do not use unrelated GOOGLE_APPLICATION_CREDENTIALS — FCM tokens are
  // project-specific and must match the mobile app (sarvedataskmanager).
  credentialMode = "missing";
  return null;
}

export function isFirebaseConfigured(): boolean {
  return credentialMode !== "missing";
}

/** Call once at server startup — logs clear error if FCM cannot send. */
export function validateFirebaseConfig(): void {
  const cred = buildCredential();
  if (!cred) {
    logger.error("firebase_not_configured", {
      hint:
        "Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY "
        + "in .env (Firebase Console → Project Settings → Service accounts "
        + "→ Generate new private key). Project: sarvedataskmanager",
      hasProjectId: Boolean(process.env.FIREBASE_PROJECT_ID),
      hasClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
      hasPrivateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY)
    });
    return;
  }

  try {
    if (!initialized) {
      admin.initializeApp({ credential: cred });
      initialized = true;
    }
    logger.info("firebase_configured", {
      mode: credentialMode,
      projectId:
        process.env.FIREBASE_PROJECT_ID ?? "(application default)"
    });
  } catch (err) {
    logger.error("firebase_init_failed", {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

export function getFirebaseAdmin(): admin.app.App {
  const cred = buildCredential();
  if (!cred) {
    throw new Error(
      "Firebase Admin not configured. Add FIREBASE_* env vars to backend .env"
    );
  }
  if (!initialized) {
    admin.initializeApp({ credential: cred });
    initialized = true;
  }
  return admin.app();
}

function publicSiteBase(): string {
  const raw =
    process.env.FRONTEND_URL?.split(",")[0]?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    "https://sarveda.com";
  return raw.replace(/\/$/, "") || "https://sarveda.com";
}

function adminDeepLink(data: Record<string, string>): string {
  const base = publicSiteBase();
  if (data.chatId) return `${base}/admin/chats/${data.chatId}`;
  if (data.orderId) return `${base}/admin/orders/${data.orderId}`;
  if (data.orderNumber) return `${base}/admin/orders`;
  if (data.taskId) return `${base}/admin/tasks?task=${encodeURIComponent(data.taskId)}`;
  return `${base}/admin`;
}

type PushPlatform = "web" | "android";

async function clearStaleToken(token: string): Promise<void> {
  await prisma.user.updateMany({
    where: { fcmToken: token },
    data: { fcmToken: null }
  });
  await prisma.user.updateMany({
    where: { fcmWebToken: token },
    data: { fcmWebToken: null }
  });
  logger.warn("fcm_token_cleared_stale", {
    tokenPrefix: token.slice(0, 12)
  });
}

export async function sendPushNotification(
  fcmToken: string,
  title: string,
  body: string,
  data: Record<string, string> = {},
  opts: { platform?: PushPlatform } = {}
): Promise<boolean> {
  try {
    const app = getFirebaseAdmin();
    const link = data.link || adminDeepLink(data);
    const stringData: Record<string, string> = {
      ...data,
      title,
      body,
      link
    };
    const platform = opts.platform ?? "android";

    // Web/PWA: include a visible notification + high urgency so Chrome delivers promptly
    // (data-only pushes are often delayed or dropped when the browser is backgrounded).
    const messageId =
      platform === "web"
        ? await app.messaging().send({
            token: fcmToken,
            data: stringData,
            webpush: {
              headers: {
                Urgency: "high",
                TTL: "120"
              },
              notification: {
                title,
                body,
                icon: `${publicSiteBase()}/icons/icon-192.png`,
                badge: `${publicSiteBase()}/icons/icon-192.png`,
                // Ensures notificationclick can deep-link when Admin is already open.
                data: stringData
              },
              fcmOptions: { link }
            }
          })
        : await app.messaging().send({
            token: fcmToken,
            notification: { title, body },
            data: stringData,
            android: {
              priority: "high",
              notification: {
                channelId: "sarveda_tasks_channel",
                color: "#075E54",
                sound: "default"
              }
            }
          });
    logger.info("fcm_push_sent", {
      messageId,
      tokenPrefix: fcmToken.slice(0, 12),
      platform
    });
    return true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("fcm_push_failed", {
      error: message,
      tokenPrefix: fcmToken.slice(0, 12)
    });
    if (
      message.includes("registration-token-not-registered") ||
      message.includes("InvalidRegistration") ||
      message.includes("NotRegistered")
    ) {
      await clearStaleToken(fcmToken);
    }
    return false;
  }
}

/** Push a directed alert to one admin: Android app token first, then web/PWA. */
export async function sendPushToAdminUser(
  userId: string,
  title: string,
  body: string,
  data: Record<string, string> = {}
): Promise<number> {
  try {
    if (!isFirebaseConfigured()) {
      logger.warn("fcm_admin_user_skip_not_configured", { title, userId });
      return 0;
    }
    const user = await prisma.user.findFirst({
      where: { id: userId, deletedAt: null, pushNotificationsEnabled: true },
      select: { email: true, fcmToken: true, fcmWebToken: true }
    });
    if (!user) {
      logger.warn("fcm_admin_user_no_push", { userId, title });
      return 0;
    }
    const mobile = user.fcmToken?.trim() || "";
    const web = user.fcmWebToken?.trim() || "";
    if (!mobile && !web) {
      logger.warn("fcm_admin_user_no_tokens", { userId, email: user.email, title });
      return 0;
    }
    let sent = 0;
    if (mobile) {
      const ok = await sendPushNotification(mobile, title, body, data, { platform: "android" });
      if (ok) sent += 1;
    }
    if (web && web !== mobile) {
      const ok = await sendPushNotification(
        web,
        title,
        body,
        { ...data, audience: "admin" },
        { platform: "web" }
      );
      if (ok) sent += 1;
    }
    logger.info("fcm_admin_user_push_done", {
      title,
      userId,
      email: user.email,
      sent,
      mobile: Boolean(mobile),
      web: Boolean(web)
    });
    return sent;
  } catch (err) {
    logger.error("fcm_admin_user_push_failed", {
      title,
      userId,
      error: err instanceof Error ? err.message : String(err)
    });
    return 0;
  }
}

export async function sendPushToEmails(
  emails: Iterable<string>,
  title: string,
  body: string,
  data: { taskId: string; type: string }
): Promise<number> {
  const list = [
    ...new Set(
      Array.from(emails)
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    )
  ];
  if (list.length === 0) return 0;
  if (!isFirebaseConfigured()) {
    logger.warn("fcm_task_skip_not_configured", { title });
    return 0;
  }

  const users = await prisma.user.findMany({
    where: {
      email: { in: list, mode: "insensitive" },
      deletedAt: null,
      pushNotificationsEnabled: true,
      adminTaskNotificationsEnabled: true,
      OR: [{ fcmToken: { not: null } }, { fcmWebToken: { not: null } }]
    },
    select: { email: true, fcmToken: true, fcmWebToken: true }
  });

  if (users.length === 0) {
    logger.warn("fcm_no_tokens_for_emails", { emails: list, title });
    return 0;
  }

  let sent = 0;
  for (const user of users) {
    const mobile = user.fcmToken?.trim() || "";
    const web = user.fcmWebToken?.trim() || "";
    if (mobile) {
      const ok = await sendPushNotification(mobile, title, body, data, { platform: "android" });
      if (ok) sent += 1;
    }
    if (web && web !== mobile) {
      const ok = await sendPushNotification(
        web,
        title,
        body,
        { ...data, audience: "admin" },
        { platform: "web" }
      );
      if (ok) sent += 1;
    }
  }
  logger.info("fcm_task_push_done", { title, sent, candidates: users.length });
  return sent;
}

/**
 * Push order/chat alerts to ADMIN / SUPER_ADMIN **web/PWA tokens only**.
 * Flutter Task Manager tokens (`fcmToken`) are ignored for commerce alerts.
 */
export async function sendPushToAdmins(
  title: string,
  body: string,
  data: Record<string, string> = {}
): Promise<number> {
  try {
    if (!isFirebaseConfigured()) {
      logger.warn("fcm_admin_skip_not_configured", { title });
      return 0;
    }
    const channel = data.type === "chat" ? "chat" : data.type === "order" ? "order" : "all";
    const users = await prisma.user.findMany({
      where: {
        role: { in: ["ADMIN", "SUPER_ADMIN"] },
        deletedAt: null,
        pushNotificationsEnabled: true,
        fcmWebToken: { not: null },
        ...(channel === "order" ? { adminOrderNotificationsEnabled: true } : {}),
        ...(channel === "chat" ? { adminChatNotificationsEnabled: true } : {})
      },
      select: {
        email: true,
        fcmWebToken: true,
        adminOrderNotificationsEnabled: true,
        adminChatNotificationsEnabled: true
      }
    });
    if (users.length === 0) {
      logger.warn("fcm_no_admin_web_tokens", {
        title,
        hint: "Admin must open /admin in Chrome and allow notifications"
      });
      return 0;
    }
    const kind = data.type === "order" ? "order" : data.type === "chat" ? "chat" : null;
    // Several admin accounts can hold the same browser token. One opt-out blocks
    // that browser, and the token is sent only once.
    const allowByToken = new Map<string, boolean>();
    for (const user of users) {
      const web = user.fcmWebToken?.trim();
      if (!web) continue;
      const blocked =
        (kind === "order" && !user.adminOrderNotificationsEnabled) ||
        (kind === "chat" && !user.adminChatNotificationsEnabled);
      if (blocked) {
        allowByToken.set(web, false);
        continue;
      }
      if (!allowByToken.has(web)) allowByToken.set(web, true);
    }
    let sent = 0;
    for (const [web, allow] of allowByToken) {
      if (!allow) continue;
      const ok = await sendPushNotification(
        web,
        title,
        body,
        { ...data, audience: "admin" },
        { platform: "web" }
      );
      if (ok) sent += 1;
    }
    logger.info("fcm_admin_push_done", {
      title,
      sent,
      candidates: users.length,
      channel: "web_only"
    });
    return sent;
  } catch (err) {
    logger.error("fcm_admin_push_failed", {
      title,
      error: err instanceof Error ? err.message : String(err)
    });
    return 0;
  }
}
