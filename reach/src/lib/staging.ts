/** A copy for trying things out. Every Vercel preview counts, so a forgotten setting can't let one email a sponsor. */
export const isStaging = (env: Record<string, string | undefined> = process.env): boolean => env.SPARK_ENV === 'staging' || env.VERCEL_ENV === 'preview';

const domain = (env: Record<string, string | undefined>) => (env.ALLOWED_DOMAIN ?? 'acmutd.co').toLowerCase();

/** Why this finished email must not leave a staging copy, or null when it may. Read from the email itself, so no way of sending gets around it. */
export function stagingBlock(rawBase64Url: string, env: Record<string, string | undefined> = process.env): string | null {
  if (!isStaging(env)) return null;
  const headers = Buffer.from(rawBase64Url, 'base64url').toString('utf8').split('\r\n\r\n')[0].replace(/\r\n[ \t]+/g, ' ');
  const all = [...headers.matchAll(/^(?:To|Cc|Bcc): (.+)$/gim)].flatMap((m) => m[1].split(',')).map((a) => a.trim().toLowerCase());
  const outside = all.filter((a) => a.split('@').length !== 2 || !a.endsWith(`@${domain(env)}`));
  const to = outside.join(', ');
  return all.length && !outside.length ? null : `This is staging, which only emails @${domain(env)} addresses. Nothing was sent to ${to || 'this contact'}`;
}
