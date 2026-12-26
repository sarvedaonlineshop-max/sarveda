const PUBLIC_PATH_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/;
const EVENT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,180}$/;

type CacheEntry<T> = { at: number; value: T };

const PATHS_TTL_MS = 60_000;
const EVENT_TTL_MS = 60_000;

let publicPathsCache: CacheEntry<string[]> | null = null;
const eventPathCache = new Map<string, CacheEntry<string | null>>();

function eventApiBase(): string {
  const direct =
    process.env.INTERNAL_API_URL?.trim() || process.env.BACKEND_PROXY_URL?.trim();
  if (direct) return direct.replace(/\/$/, "");
  return "http://127.0.0.1:5000";
}

async function readApiData(path: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${eventApiBase()}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { success?: boolean; data?: Record<string, unknown> };
    if (!json?.success || !json.data) return null;
    return json.data;
  } catch {
    return null;
  }
}

function asPublicPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  return PUBLIC_PATH_RE.test(path) ? path : null;
}

export async function listCachedEventPublicPaths(): Promise<string[]> {
  if (publicPathsCache && Date.now() - publicPathsCache.at < PATHS_TTL_MS) {
    return publicPathsCache.value;
  }
  const data = await readApiData("/api/events/sitemap/public-paths");
  const raw = Array.isArray(data?.paths) ? data.paths : [];
  const paths = raw.map(asPublicPath).filter((path): path is string => Boolean(path));
  publicPathsCache = { at: Date.now(), value: paths };
  return paths;
}

export async function publicPathForEventSlug(slug: string): Promise<string | null> {
  if (!EVENT_SLUG_RE.test(slug)) return null;
  const cached = eventPathCache.get(slug);
  if (cached && Date.now() - cached.at < EVENT_TTL_MS) return cached.value;
  const data = await readApiData(`/api/events/${encodeURIComponent(slug)}`);
  const event = data?.event;
  const publicPath =
    event && typeof event === "object"
      ? asPublicPath((event as { publicPath?: unknown }).publicPath)
      : null;
  eventPathCache.set(slug, { at: Date.now(), value: publicPath });
  return publicPath;
}

export function canonicalPublicPath(requested: string, paths: string[]): string | null {
  const match = paths.find((path) => path.toLowerCase() === requested.toLowerCase());
  if (!match || match === requested) return null;
  return match;
}

export function eventSlugFromPathname(pathname: string): string | null {
  const match = /^\/event\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function topLevelSegment(pathname: string): string | null {
  const match = /^\/([^/]+)\/?$/.exec(pathname);
  if (!match?.[1]) return null;
  try {
    const segment = decodeURIComponent(match[1]);
    return PUBLIC_PATH_RE.test(segment) ? segment : null;
  } catch {
    return null;
  }
}
