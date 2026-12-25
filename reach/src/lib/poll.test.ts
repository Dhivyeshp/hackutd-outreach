import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { poll } from './poll';

const page = { visibilityState: 'visible' };
const heard: Record<string, () => void> = {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', { addEventListener: (e: string, f: () => void) => (heard[e] = f) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('refreshes only while someone is looking, and catches up when they come back', () => {
  const refresh = vi.fn();
  const stop = poll(refresh, 10_000);
  vi.advanceTimersByTime(30_000);
  expect(refresh).toHaveBeenCalledTimes(3);
  page.visibilityState = 'hidden';
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(3);
  page.visibilityState = 'visible';
  vi.advanceTimersByTime(1_000);
  expect(refresh).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(60 * 60_000);
  const idle = refresh.mock.calls.length;
  vi.advanceTimersByTime(60 * 60_000);
  expect(refresh).toHaveBeenCalledTimes(idle);
  heard.keydown();
  vi.advanceTimersByTime(1_000);
  expect(refresh).toHaveBeenCalledTimes(idle + 1);
  stop();
  heard.keydown();
  vi.advanceTimersByTime(60_000);
  expect(refresh).toHaveBeenCalledTimes(idle + 1);
});
