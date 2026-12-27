import { timingSafeEqual } from 'node:crypto';
import { getServerSession, type NextAuthOptions } from 'next-auth';
import { cookies } from 'next/headers';
import GoogleProvider from 'next-auth/providers/google';
import { encryptSecret } from './crypto';
import { prisma } from './db';
import { HttpError } from './http';
import { noteScope } from './gmail-scope';
import { VIEW_COOKIE } from './view-as';

const domain = () => (process.env.ALLOWED_DOMAIN ?? 'acmutd.co').toLowerCase();
const adminEmail = () => process.env.ADMIN_EMAIL?.toLowerCase();

const BASE_SCOPE = 'openid email profile';
/** `gmail.modify` is for archiving and the like. Everything else works without it, so it's fine to leave it unticked. */
const GMAIL_SCOPE = `${BASE_SCOPE} ${['send', 'readonly', 'modify'].map((s) => `https://www.googleapis.com/auth/gmail.${s}`).join(' ')}`;

const google = (id: string, scope: string, offline: boolean) =>
  GoogleProvider({
    id,
    name: 'Google',
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    authorization: {
      params: { scope, hd: domain(), ...(offline ? { access_type: 'offline', prompt: 'consent' } : {}) },
    },
  });

export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt' },
  providers: [google('google', BASE_SCOPE, false), google('gmail', GMAIL_SCOPE, true)],
  pages: { signIn: '/', error: '/' },
  callbacks: {
    async signIn({ account, profile }) {
      const email = profile?.email?.toLowerCase();
      const claims = profile as { email_verified?: boolean; hd?: string } | undefined;
      if (!email || claims?.email_verified !== true || email.split('@')[1] !== domain() || claims.hd?.toLowerCase() !== domain()) {
        return false;
      }

      let user = await prisma.user.findUnique({ where: { email } });
      if (!user && email === adminEmail()) {
        user = await prisma.user.create({ data: { email, name: profile?.name ?? '', role: 'ADMIN' } });
      }
      if (!user || user.disabled) return false; // not invited, or offboarded
      if (email === adminEmail() && user.role !== 'ADMIN') {
        user = await prisma.user.update({ where: { email }, data: { role: 'ADMIN' } });
      }

      const patch: {
        name?: string;
        encryptedRefreshToken?: string;
        gmailConnected?: boolean;
        paused?: boolean;
        pausedReason?: null;
      } = {};
      if (!user.name && profile?.name) patch.name = profile.name;
      const granted = account?.scope ?? '';
      const hasGmailScopes = granted.includes('gmail.send') && granted.includes('gmail.readonly');
      const connecting = account?.provider === 'gmail' && !!account.refresh_token && hasGmailScopes;
      if (connecting) {
        patch.encryptedRefreshToken = encryptSecret(account.refresh_token!);
        patch.gmailConnected = true;
        if (user.pausedReason === 'gmail auth expired') {
          patch.paused = false;
          patch.pausedReason = null;
        }
      }
      if (Object.keys(patch).length) await prisma.user.update({ where: { id: user.id }, data: patch });
      if (connecting) await noteScope(user.id, granted);
      return true;
    },
    async jwt({ token, profile }) {
      if (profile?.email) token.email = profile.email.toLowerCase();
      return token;
    },
  },
};

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Whose sign-in this is, read from the cookie alone. Says nothing about whether they were removed since. */
export const signedInEmail = async () => (await getServerSession(authOptions))?.user?.email?.toLowerCase() ?? null;

/** Who is really signed in, from the DB: roles and pauses are always read fresh, never trusted from the token. */
async function signedIn() {
  const email = await signedInEmail();
  if (!email) return null;
  const user = await prisma.user.findUnique({ where: { email } });
  return user && !user.disabled ? user : null;
}

/**
 * Whose SPARK to show: the person signed in, or the one a super admin is looking at it as (`viewed`). Their Gmail key is
 * left out then, and `handle` refuses every change. If that person can't be viewed any more it stays read-only until stopped.
 */
export async function getCurrentUser() {
  const me = await signedIn();
  if (!me) return null;
  const id = (await cookies()).get(VIEW_COOKIE)?.value;
  if (!id) return { ...me, viewed: false };
  const them = me.role === 'ADMIN' ? await prisma.user.findFirst({ where: { id, disabled: false, role: 'ORGANIZER' } }) : null;
  return { ...(them ?? me), encryptedRefreshToken: null, viewed: true };
}

/** The person signed in, even while they look at SPARK as someone else. */
export async function requireSelf() {
  const user = await signedIn();
  if (!user) throw new HttpError(401, 'Sign in required');
  return { ...user, viewed: false };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, 'Sign in required');
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== 'ADMIN') throw new HttpError(403, 'Only a super admin can do this');
  return user;
}

/** Cron routes: bearer check against CRON_SECRET (timing-safe). */
export function requireCron(req: Request): void {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret ?? ''}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) {
    throw new HttpError(401, 'Unauthorized');
  }
}
