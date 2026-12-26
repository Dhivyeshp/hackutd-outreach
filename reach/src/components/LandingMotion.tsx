'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Fades things in as they are scrolled to, once each. Everything starts visible in the HTML and only what is still
 * below the window gets hidden, so nothing flashes and nothing is lost without JavaScript.
 */
export function LandingMotion({ className, children }: { className: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const waiting = [...root.current.querySelectorAll('.in')].filter((el) => el.getBoundingClientRect().top > innerHeight * 0.95);
    waiting.forEach((el) => el.classList.add('unseen'));
    const seen = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ isIntersecting, boundingClientRect, target }) => {
          // Jumped past, by a link or the End key: show it too.
          if (!isIntersecting && boundingClientRect.top > 0) return;
          target.classList.remove('unseen');
          seen.unobserve(target);
        }),
      { rootMargin: '0px 0px -10% 0px' },
    );
    waiting.forEach((el) => seen.observe(el));
    return () => {
      seen.disconnect();
      waiting.forEach((el) => el.classList.remove('unseen'));
    };
  }, []);
  return <div ref={root} className={className}>{children}</div>;
}
