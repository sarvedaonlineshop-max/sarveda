import { prisma } from "../../config/db";

const PUBLIC_PATH_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/;

const RESERVED_PUBLIC_PATHS = new Set(
  [
    "about",
    "admin",
    "api",
    "cart",
    "chat",
    "checkout",
    "complaints",
    "contact",
    "course",
    "courses",
    "event",
    "event-checkout",
    "events",
    "forgot-password",
    "insights",
    "login",
    "mentor",
    "mentors",
    "my-account",
    "offers",
    "order",
    "payment-failed",
    "privacy",
    "product",
    "product-category",
    "profile",
    "refunds",
    "reset-password",
    "retreat",
    "retreats",
    "search",
    "shipping",
    "shop",
    "signup",
    "store",
    "terms",
    "track",
    "vaidya",
    "vaidyas"
  ].map((s) => s.toLowerCase())
);

export function normalizeEventPublicPath(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!value) return null;
  if (!PUBLIC_PATH_RE.test(value)) {
    throw new Error("Public URL can use letters, numbers, and hyphens only");
  }
  if (RESERVED_PUBLIC_PATHS.has(value.toLowerCase())) {
    throw new Error("That public URL is reserved for another page");
  }
  return value;
}

export async function assertEventPublicPathAvailable(
  publicPath: string,
  excludeEventId?: string
): Promise<void> {
  const taken = await prisma.event.findFirst({
    where: {
      publicPath: { equals: publicPath, mode: "insensitive" },
      ...(excludeEventId ? { NOT: { id: excludeEventId } } : {})
    },
    select: { id: true }
  });
  if (taken) throw new Error("That public URL is already used by another event");

  const [cms, blog] = await Promise.all([
    prisma.cmsPage.findFirst({
      where: { slug: { equals: publicPath, mode: "insensitive" } },
      select: { id: true }
    }),
    prisma.blogPost.findFirst({
      where: { slug: { equals: publicPath, mode: "insensitive" } },
      select: { id: true }
    })
  ]);
  if (cms || blog) throw new Error("That public URL is already used by another page");
}
