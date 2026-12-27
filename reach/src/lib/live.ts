import { createHash, createHmac } from 'node:crypto';

/**
 * Live team chat over Pusher: who is typing, and a nudge to fetch when there's a new message. The messages themselves
 * never go through it. Without keys, or when Pusher is down, the chat still refreshes on its timer.
 */
interface Keys {
  id: string;
  key: string;
  secret: string;
  cluster: string;
}
function keys(): Keys | null {
  const [id, key, secret, cluster] = ['PUSHER_APP_ID', 'PUSHER_KEY', 'PUSHER_SECRET', 'PUSHER_CLUSTER'].map((k) => process.env[k]?.trim() ?? '');
  // The cluster goes into a host name, so nothing but a plain name like us2.
  return id && key && secret && /^[a-z0-9-]+$/.test(cluster) ? { id, key, secret, cluster } : null;
}

export type ChatKind = 'contact' | 'mail';
export interface Live {
  key: string;
  cluster: string;
  channel: string;
}
const channelFor = (kind: ChatKind, id: string) => `presence-${kind}-${id}`;
export function parseChannel(channel: string): { kind: ChatKind; id: string } | null {
  const m = /^presence-(contact|mail)-([\w-]{1,64})$/.exec(channel);
  return m ? { kind: m[1] as ChatKind, id: m[2] } : null;
}

/** What the page needs to connect. The key is meant to be public; the secret never leaves the server. */
export function liveFor(kind: ChatKind, id: string): Live | null {
  const k = keys();
  return k && { key: k.key, cluster: k.cluster, channel: channelFor(kind, id) };
}

/** One for each person, so their app hears that there is a notification without asking the database all day. */
const newsChannel = (userId: string) => `private-user-${userId}`;
export function newsFor(userId: string): Live | null {
  const k = keys();
  return k && { key: k.key, cluster: k.cluster, channel: newsChannel(userId) };
}
/** Pusher's proof for someone's own channel. Null for anyone else's. */
export function admitToNews(userId: string, socketId: string, channel: string): { auth: string } | null {
  const k = keys();
  return k && channel === newsChannel(userId) ? { auth: `${k.key}:${sign(k.secret, `${socketId}:${channel}`)}` } : null;
}

export const sign = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');

/** Pusher's proof that this person may join. Only call it after checking that they may open the chat. */
export function admit(user: { id: string; name: string; email: string }, socketId: string, channel: string): { auth: string; channel_data: string } | null {
  const k = keys();
  if (!k) return null;
  // Signed, so nobody can type under someone else's name.
  const channel_data = JSON.stringify({ user_id: user.id, user_info: { name: user.name || user.email } });
  return { auth: `${k.key}:${sign(k.secret, `${socketId}:${channel}:${channel_data}`)}`, channel_data };
}

export function eventQuery(k: { id: string; key: string; secret: string }, body: string, seconds: number): string {
  const query = `auth_key=${k.key}&auth_timestamp=${seconds}&auth_version=1.0&body_md5=${createHash('md5').update(body).digest('hex')}`;
  return `${query}&auth_signature=${sign(k.secret, `POST\n/apps/${k.id}/events\n${query}`)}`;
}

async function trigger(name: string, channels: string[], data: object): Promise<void> {
  const k = keys();
  if (!k) return;
  const body = JSON.stringify({ name, channels, data: JSON.stringify(data) });
  try {
    const res = await fetch(`https://api-${k.cluster}.pusher.com/apps/${k.id}/events?${eventQuery(k, body, Math.floor(Date.now() / 1000))}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(4_000) });
    if (!res.ok) process.stderr.write(`live chat: Pusher answered ${res.status}\n`);
  } catch (err) {
    process.stderr.write(`live chat: ${err instanceof Error ? err.message : String(err)}\n`);
  }
}

/** Tell everyone with this chat open to fetch it again. Never throws: the message is already saved. */
export const nudge = (kind: ChatKind, id: string, by: string) => trigger('changed', [channelFor(kind, id)], { by });

/** Tell these people's apps to look now. Only says when, never what. */
export const tellNews = (userIds: readonly string[]) => trigger('news', userIds.map(newsChannel), { at: Date.now() });
