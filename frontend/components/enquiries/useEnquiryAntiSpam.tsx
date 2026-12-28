"use client";

import Script from "next/script";
import { useCallback, useEffect, useId, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "compact" | "flexible";
          appearance?: "always" | "execute" | "interaction-only";
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export type EnquiryAntiSpamPayload = {
  website: string;
  formOpenedAt: number;
  turnstileToken?: string;
};

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

/**
 * Invisible honeypot + form timing + optional Cloudflare Turnstile.
 * Include `antiSpamPayload()` in every enquiry/contact JSON body.
 */
export function useEnquiryAntiSpam(options: { quiet?: boolean } = {}) {
  const quiet = options.quiet === true;
  const formOpenedAt = useRef(Date.now());
  const [turnstileToken, setTurnstileToken] = useState("");
  const [scriptReady, setScriptReady] = useState(false);
  const widgetHostId = `cf-turnstile-${useId().replace(/:/g, "")}`;
  const widgetIdRef = useRef<string | null>(null);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken("");
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    if (!SITE_KEY || !scriptReady) return;
    const el = document.getElementById(widgetHostId);
    if (!el || !window.turnstile || widgetIdRef.current) return;
    try {
      widgetIdRef.current = window.turnstile.render(el, {
        sitekey: SITE_KEY,
        callback: (token) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": () => setTurnstileToken(""),
        theme: "light",
        size: "flexible",
        appearance: quiet ? "interaction-only" : "always"
      });
    } catch {
      /* ignore render races */
    }
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          /* ignore */
        }
        widgetIdRef.current = null;
      }
    };
  }, [scriptReady, widgetHostId, quiet]);

  function antiSpamPayload(): EnquiryAntiSpamPayload {
    return {
      website: "",
      formOpenedAt: formOpenedAt.current,
      ...(turnstileToken ? { turnstileToken } : {})
    };
  }

  const honeypot = (
    <div
      className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0"
      style={{ clip: "rect(0, 0, 0, 0)", clipPath: "inset(50%)" }}
      aria-hidden="true"
    >
      <label>
        Website
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </label>
    </div>
  );

  const turnstile = SITE_KEY ? (
    <div className="w-full min-w-0 max-w-full overflow-hidden">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
      />
      {quiet ? null : (
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
          Security check
        </p>
      )}
      <div id={widgetHostId} className="cf-turnstile-host w-full min-w-0 max-w-full overflow-hidden" />
    </div>
  ) : null;

  const fields = (
    <>
      {honeypot}
      {turnstile}
    </>
  );

  return {
    fields,
    honeypot,
    turnstile,
    antiSpamPayload,
    resetTurnstile,
    turnstileRequired: Boolean(SITE_KEY),
    turnstileReady: !SITE_KEY || Boolean(turnstileToken)
  };
}
