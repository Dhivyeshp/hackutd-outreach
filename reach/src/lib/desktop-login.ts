import { createHash, randomUUID } from 'node:crypto';
import { decode, encode } from 'next-auth/jwt';
import { prisma } from './db';
import { HttpError } from './http';

/*
 * Google refuses to sign people in inside an app's own window, so the desktop app sends them to their browser and
 * gets a code back. The code works once, for a minute, and only for the app that asked: it has to show the secret
 * whose fingerprint (the challenge) it sent along at the start.
 */
export const CHALLENGE = /^[\w-]{43}$/;
export const APP_LINK = 'hackutd-spark://auth';
const CODE_SECONDS = 60;
export const SESSION_SECONDS = 30 * 86_400;

const secret = () => {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error('NEXTAUTH_SECRET not configured');
  return s;
};
/** Different from the session secret, so a code can never be used as a session. */
const codeSecret = () => `${secret()}:desktop-code`;

export const makeCode = (email: string, challenge: string): Promise<string> => encode({ token: { email, challenge, once: randomUUID() }, secret: codeSecret(), maxAge: CODE_SECONDS });

/** Whose code this is, if it is good. Uses it up. */
export async function redeemCode(code: string, verifier: string): Promise<string> {
  const bad = new HttpError(401, 'That sign-in link is no longer good. Start again from the app');
  const t = await decode({ token: code, secret: codeSecret() }).catch(() => null);
  if (!t?.email || typeof t.once !== 'string' || t.challenge !== createHash('sha256').update(verifier).digest('base64url')) throw bad;
  const user = await prisma.user.findUnique({ where: { email: t.email } });
  if (!user || user.disabled) throw bad;
  const used = await prisma.processedMessage.createMany({ data: [{ id: `desktop:${t.once}`, userId: user.id }], skipDuplicates: true });
  if (!used.count) throw bad;
  return user.email;
}

/** The same session a browser gets, under the name NextAuth looks for. */
export async function sessionCookie(email: string) {
  const secure = (process.env.NEXTAUTH_URL ?? '').startsWith('https://') || !!process.env.VERCEL;
  return {
    name: `${secure ? '__Secure-' : ''}next-auth.session-token`,
    value: await encode({ token: { email }, secret: secret(), maxAge: SESSION_SECONDS }),
    options: { httpOnly: true, sameSite: 'lax' as const, secure, path: '/', maxAge: SESSION_SECONDS },
  };
}
