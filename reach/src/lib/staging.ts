/** A copy for trying things out. Every Vercel preview counts, so a forgotten setting can't let one email a sponsor. */
export const isStaging = (env: Record<string, string | undefined> = process.env): boolean => env.SPARK_ENV === 'staging' || env.VERCEL_ENV === 'preview';

const domain = (env: Record<string, string | undefined>) => (env.ALLOWED_DOMAIN ?? 'acmutd.co').toLowerCase();

/** Why this finished email must not leave a staging copy, or null when it may. Read from the email itself, so no way of sending gets around it. */
export function stagingBlock(rawBase64Url: string, env: Record<string, string | undefined> = process.env): string | null {
  if (!isStaging(env)) return null;
  const headers = Buffer.from(rawBase64Url, 'base64url').toString('utf8').split('\r\n\r\n')[0];
  const to = headers.match(/^To: (.+)$/m)?.[1].trim().toLowerCase() ?? '';
  return to.split('@').length === 2 && to.endsWith(`@${domain(env)}`) ? null : `This is staging, which only emails @${domain(env)} addresses. Nothing was sent to ${to || 'this contact'}`;
}
