'use client';

import { Analytics } from '@vercel/analytics/next';

/** Which email or contact someone opened, and what they searched for, is nobody's business but theirs. */
const page = (url: string) => {
  const u = new URL(url);
  return u.origin + u.pathname.replace(/^\/(c|mail|shared|tags?)\/.+/, '/$1');
};

/** Counts visits to each page for the Analytics tab in Vercel. */
export const Visits = () => <Analytics beforeSend={(e) => ({ ...e, url: page(e.url) })} />;
