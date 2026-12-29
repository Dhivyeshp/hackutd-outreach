import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP, oldApp } from './new-version';

const agent = (v: string) => `Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) SPARK/${v} Chrome/156.0.0.0 Electron/45.8.2 Safari/537.36`;

describe('the installed app', () => {
  it('is old only when a newer one is out', () => {
    expect(['1.2.0', '1.0.9', '0.9.0', '1.3.0', '1.3.1', '1.10.0', '2.0.0'].map((v) => oldApp(agent(v), '1.3.0'))).toEqual([true, true, true, false, false, false, false]);
    expect(oldApp(agent('1.9.0'), '1.10.0')).toBe(true);
  });
  it('is never a browser', () => expect(oldApp('Mozilla/5.0 (Macintosh) Chrome/156.0.0.0 Safari/537.36')).toBe(false));
  // Vercel may only see this folder.
  it.skipIf(!existsSync('../desktop/package.json'))('knows the version in desktop/package.json', () => expect(JSON.parse(readFileSync('../desktop/package.json', 'utf8')).version).toBe(APP));
});

describe('a release while SPARK is open', () => {
  const store = new Map<string, string>();
  const fetched = vi.fn();
  let said = 'one';
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    store.clear();
    fetched.mockReset().mockImplementation(async () => new Response(said));
    vi.stubEnv('SPARK_BUILD', 'one');
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal('navigator', { userAgent: agent('1.0.0') });
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const wait = (min: number) => vi.advanceTimersByTime(min * 60_000);

  it('is noticed within ten minutes, comes before the app, and comes back an hour after Later', async () => {
    const v = await import('./new-version');
    await v.checkVersion();
    expect(fetched).not.toHaveBeenCalled();
    wait(10);
    said = 'two';
    await Promise.all([v.checkVersion(), v.checkVersion()]);
    expect([fetched.mock.calls.length, v.updateNow()]).toEqual([1, 'site']);
    v.later('site');
    expect(v.updateNow()).toBe('app');
    v.later('app');
    expect(v.updateNow()).toBeNull();
    wait(60);
    expect(v.updateNow()).toBe('site');
  });
  it('ignores the same version, a page from the Wi-Fi, and being offline', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Chrome' });
    const v = await import('./new-version');
    for (const answer of [async () => new Response('one'), async () => new Response('<html>Sign in to Wi-Fi</html>'), async () => new Response('two', { status: 500 }), async () => { throw new TypeError('offline'); }]) {
      wait(10);
      fetched.mockImplementation(answer);
      await v.checkVersion();
      expect(v.updateNow()).toBeNull();
    }
    expect(fetched).toHaveBeenCalledTimes(4);
  });
});
