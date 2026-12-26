/** Public href for an event. A custom path wins over /event/[slug]. */
export function eventPublicHref(event: { slug: string; publicPath?: string | null }): string {
  const path = event.publicPath?.trim();
  return path ? `/${path}` : `/event/${event.slug}`;
}
