import { describe, expect, it } from 'vitest';
import { needsApp, openToBrowsers } from './app-only';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const APP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) SPARK/1.0.0 Chrome/140.0.0.0 Electron/45.0.0 Safari/537.36';
const live = { NODE_ENV: 'production', VERCEL_ENV: 'production' };

describe('app only', () => {
  it('sends browsers to the app and lets the app in', () => {
    expect(needsApp(CHROME, live)).toBe(true);
    expect(needsApp(null, live)).toBe(true);
    expect(needsApp(APP, live)).toBe(false);
  });
  it('stays out of the way in development, on staging and when switched off', () => {
    expect(needsApp(CHROME, { NODE_ENV: 'development' })).toBe(false);
    expect(needsApp(CHROME, { ...live, VERCEL_ENV: 'preview' })).toBe(false);
    expect(needsApp(CHROME, { ...live, SPARK_BROWSER: 'on' })).toBe(false);
  });
  it('opens only the front door to browsers', () => {
    for (const p of ['/', '/download', '/desktop/login', '/desktop/gmail', '/api/auth/callback/google', '/api/desktop/code', '/api/cron/send', '/api/health']) expect(openToBrowsers(p), p).toBe(true);
    for (const p of ['/contacts', '/c/abc', '/admin', '/activity', '/review', '/api/contacts', '/api/contacts/x/thread', '/api/push/recent', '/api/authx/y', '/downloads', '/api/health/x']) expect(openToBrowsers(p), p).toBe(false);
  });
});
