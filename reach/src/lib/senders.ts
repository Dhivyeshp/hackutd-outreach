import type { User } from '@prisma/client';
import type { SenderState } from './delivery';
import type { Kind } from './kind';
import { inSendWindow } from './scheduler';

export const senderState = (u: User, kind: Kind, now = new Date()): SenderState => ({
  gmailConnected: u.gmailConnected && !!u.encryptedRefreshToken,
  disabled: u.disabled,
  paused: u.paused,
  pausedReason: u.pausedReason,
  kindPaused: u.pausedKinds.includes(kind),
  inWindow: inSendWindow(now, u.timezone),
});
