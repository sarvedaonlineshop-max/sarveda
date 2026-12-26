import fs from "node:fs";
import path from "node:path";

/**
 * Top-level App Router segments. CMS/blog pages that reuse these slugs must not
 * be passed to app/[slug] generateStaticParams, or Next can prerender /events
 * and similar real routes as the empty CMS page.
 */
export function reservedAppSlugs(): Set<string> {
  const reserved = new Set<string>(["api", "shop", "store"]);
  const appDir = path.join(process.cwd(), "app");

  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith("_") || ent.name.startsWith("[")) continue;
      if (ent.name.startsWith("(") && ent.name.endsWith(")")) {
        walk(path.join(dir, ent.name));
        continue;
      }
      reserved.add(ent.name);
    }
  };

  walk(appDir);
  return reserved;
}
