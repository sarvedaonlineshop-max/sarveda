"use client";

import { useEffect, useRef } from "react";

/** Plays muted while at least half of it is on screen; the visitor can turn sound on. */
export function PromoVideo({ src, title }: { src: string; title: string }) {
  // A still with the same name as the video (.jpg) is shown before it plays, if there is one.
  const poster = src.replace(/\.mp4$/i, ".jpg");
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // React does not reliably set the muted attribute, and browsers only autoplay muted video.
    video.muted = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.5 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [src]);

  return (
    <video
      ref={ref}
      src={src}
      poster={poster === src ? undefined : poster}
      muted
      loop
      playsInline
      controls
      preload="metadata"
      aria-label={`${title} promo video`}
      className="block aspect-video w-full rounded-lg bg-black object-contain"
    />
  );
}
