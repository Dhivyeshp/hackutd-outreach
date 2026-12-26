import { requireUser } from '@/lib/auth';
import { GmailClient } from '@/lib/gmail';
import { handle } from '@/lib/http';

/** Your Google profile picture. Without one the icon keeps showing your initial, so there is nothing to report. */
export const GET = handle(async () => {
  const user = await requireUser();
  const none = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'private, max-age=600' } });
  if (!user.gmailConnected || !user.encryptedRefreshToken) return none();
  const picture = await GmailClient.forRefreshToken(user.encryptedRefreshToken).profilePicture().catch(() => null);
  if (!picture) return none();
  return new Response(picture.data, { headers: { 'Content-Type': picture.type, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=86400' } });
});
