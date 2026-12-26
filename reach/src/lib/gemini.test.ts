import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askGemini } from './gemini';

const ask = (over = {}) => askGemini({ label: 'test', system: 's', text: 't', parse: (t) => t || null, unusable: 'no good', timeoutMs: 50_000, quick: true, ...over });
const answer = (text: string) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
const slow = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
const modelOf = (call: unknown[]) => /models\/([^:]+)/.exec(String(call[0]))?.[1];

describe('askGemini', () => {
  const call = vi.fn();
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'k');
    vi.stubGlobal('fetch', call);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });
  afterEach(() => {
    call.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks the fast model first when someone is waiting, and leaves time for the others', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout');
    call.mockImplementationOnce(slow).mockImplementationOnce(async () => answer('Hi Dana'));
    expect(await ask()).toBe('Hi Dana');
    expect(call.mock.calls.map(modelOf)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    expect(limit.mock.calls[0][0]).toBeLessThan(17_000);
  });
  it('asks the best model first otherwise', async () => {
    call.mockImplementation(async () => answer('ok'));
    await ask({ quick: false });
    expect(call.mock.calls.map(modelOf)).toEqual(['gemini-3.8-flash']);
  });
  it('says whether it was slow or out of reach', async () => {
    call.mockImplementation(slow);
    await expect(ask()).rejects.toThrow('took too long');
    call.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    await expect(ask()).rejects.toThrow('could not be reached');
  });
  it('stops at a refused key', async () => {
    call.mockImplementation(async () => Response.json({ error: { message: 'API key not valid' } }, { status: 400 }));
    await expect(ask()).rejects.toThrow('key was refused');
    expect(call).toHaveBeenCalledTimes(1);
  });
});
