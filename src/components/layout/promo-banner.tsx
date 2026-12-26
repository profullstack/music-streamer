'use client';

import { useEffect, useState } from 'react';

/**
 * Thin dismissible top promo banner for 4K Media (premium 4K IPTV),
 * featured on ch4nnels.com with discount code GEORGE10.
 *
 * - First visible element in <body>, above the header, on every page.
 * - Dismissal persists across pages via localStorage key
 *   `promo-4kmedia-dismissed`.
 * - CSP-safe: the dismissal handler lives in this client bundle, not in an
 *   inline <script>. All localStorage access is wrapped in try/catch so a
 *   blocked or unavailable store can never break the page.
 */
const STORAGE_KEY = 'promo-4kmedia-dismissed';

export function PromoBanner(): React.ReactElement | null {
  // Render nothing on the server and on first client paint, then reveal if the
  // visitor has not dismissed it. Avoids a hydration mismatch and a flash of a
  // banner the visitor already closed.
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) !== '1') {
        setVisible(true);
      }
    } catch {
      // localStorage unavailable (private mode, blocked): show the banner,
      // it just will not remember being dismissed.
      setVisible(true);
    }
  }, []);

  function dismiss(): void {
    setVisible(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Ignore: dismissal simply will not persist.
    }
  }

  if (!visible) {
    return null;
  }

  return (
    <div
      id="promo-4k"
      className="relative z-50 flex items-center justify-center gap-3 bg-gradient-accent px-10 py-2 text-center text-sm text-white"
    >
      <a
        href="https://ch4nnels.com/p/4kmedia"
        target="_blank"
        rel="noopener sponsored"
        className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-medium hover:underline"
      >
        <span>
          Watch everything in 4K — premium IPTV from 4K Media. Use code{' '}
          <strong className="font-semibold">GEORGE10</strong>
        </span>
        <span className="whitespace-nowrap font-semibold underline">Get it →</span>
      </a>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss 4K Media promotion"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-0.5 text-base leading-none text-white/80 hover:bg-white/15 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
      >
        ×
      </button>
    </div>
  );
}
