import { HttpError } from './http';

/**
 * Free Gemini models, best first. Each has its own daily limit on the free tier, so when one runs out, is busy or has
 * been retired, the next one is tried. The last name is Google's alias for whatever Flash-Lite is current.
 */
const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];
/** Flash thinks before it writes; Flash-Lite hardly does, so it answers in seconds. For when someone is waiting. */
const QUICK = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-lite-latest'];
const API = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';

const failed = (message: string, status = 502) => new HttpError(status, message, 'E_AI');

interface GeminiReply {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  error?: { message?: string; status?: string };
}

function textOf(reply: GeminiReply): string {
  const top = reply.candidates?.[0];
  if (top?.finishReason !== 'STOP') return '';
  return (top.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
}

export interface Ask<T> {
  /** For the server log. */
  label: string;
  system: string;
  text: string;
  /** Answer as JSON in this shape. */
  schema?: object;
  /** Null means the answer is unusable, so the next model is tried. */
  parse: (text: string) => T | null;
  unusable: string;
  timeoutMs: number;
  /** Someone is waiting: fastest model first, and no model may use up the others' time. */
  quick?: boolean;
}

export async function askGemini<T>(o: Ask<T>): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw failed("AI isn't set up yet. Add GEMINI_API_KEY to the app's settings", 503);
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: o.system }] },
    contents: [{ role: 'user', parts: [{ text: o.text }] }],
    generationConfig: { ...(o.schema ? { responseMimeType: 'application/json', responseJsonSchema: o.schema } : {}), maxOutputTokens: 32_000 },
  });

  const deadline = Date.now() + o.timeoutMs;
  const models = o.quick ? QUICK : MODELS;
  const perTry = o.quick ? Math.floor(o.timeoutMs / models.length) : 50_000;
  let problem = failed('The AI took too long. Try again');
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 5_000) break;
    let status: number;
    let reply: GeminiReply;
    try {
      const res = await fetch(`${API}/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body,
        signal: AbortSignal.timeout(Math.min(left, perTry)),
      });
      status = res.status;
      reply = (await res.json()) as GeminiReply;
    } catch (e) {
      process.stderr.write(`${o.label}: ${model}: ${e instanceof Error ? e.message : String(e)}\n`);
      problem = failed(e instanceof Error && e.name === 'TimeoutError' ? 'The AI took too long. Try again' : 'The AI could not be reached. Try again');
      continue;
    }
    if (status === 200) {
      const answer = o.parse(textOf(reply));
      if (answer !== null) return answer;
      process.stderr.write(`${o.label}: ${model}: unusable reply (${reply.candidates?.[0]?.finishReason ?? 'blocked'})\n`);
      problem = failed(o.unusable);
      continue;
    }
    const why = reply.error?.message ?? '';
    process.stderr.write(`${o.label}: ${model}: ${status} ${reply.error?.status ?? ''} ${why.slice(0, 300)}\n`);
    // A bad key is bad for every model, so stop here.
    if (status === 401 || status === 403 || /api key/i.test(why)) throw failed('The Gemini API key was refused. Check GEMINI_API_KEY', 503);
    problem = status === 429 ? failed('The free AI limit is used up for now. Wait a minute and try again, or come back tomorrow', 503) : failed('The AI had a problem. Try again in a minute');
  }
  throw problem;
}
