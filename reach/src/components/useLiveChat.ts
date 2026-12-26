import type { PresenceChannel } from 'pusher-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import type { Live } from '@/lib/live';

/** Say "typing" at most this often, and forget someone who hasn't said it for a bit longer. */
const SAY_MS = 3_000;
const FORGET_MS = 5_000;

/** Who else is typing in this chat, and `onChange` when a message comes or goes. Does nothing while `live` is null. */
export function useLiveChat(live: Live | null | undefined, onChange: () => void) {
  const [typing, setTyping] = useState<{ id: string; name: string }[]>([]);
  const [connected, setConnected] = useState(false);
  const room = useRef<PresenceChannel | null>(null);
  const said = useRef(0);
  const { key, cluster, channel } = live ?? {};

  useEffect(() => {
    if (!key || !cluster || !channel) return;
    let closed = false;
    let close = () => {};
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const forget = (id: string) => {
      clearTimeout(timers.get(id));
      timers.delete(id);
      setTyping((now) => now.filter((t) => t.id !== id));
    };
    // Loaded only when a chat is open, so the rest of SPARK doesn't carry it.
    void import('pusher-js').then(({ default: Pusher }) => {
      if (closed) return;
      const pusher = new Pusher(key, {
        cluster,
        enableStats: false,
        channelAuthorization: {
          endpoint: '/api/live',
          transport: 'ajax',
          customHandler: ({ socketId, channelName }, done) => {
            api<{ auth: string; channel_data: string }>('/api/live', { body: { socketId, channel: channelName } }).then((pass) => done(null, pass), (e: Error) => done(e, null));
          },
        },
      });
      close = () => pusher.disconnect();
      const joined = pusher.subscribe(channel) as PresenceChannel;
      const me = () => (joined.members.me as { id: string } | null)?.id;
      joined.bind('pusher:subscription_succeeded', () => { room.current = joined; setConnected(true); });
      pusher.connection.bind('state_change', ({ current }: { current: string }) => { if (current !== 'connected') setConnected(false); });
      joined.bind('client-typing', (_: unknown, from?: { user_id?: string }) => {
        const who = from?.user_id && from.user_id !== me() ? (joined.members.get(from.user_id) as { id: string; info: { name: string } } | null) : null;
        if (!who) return;
        clearTimeout(timers.get(who.id));
        timers.set(who.id, setTimeout(() => forget(who.id), FORGET_MS));
        setTyping((now) => (now.some((t) => t.id === who.id) ? now : [...now, { id: who.id, name: who.info.name }]));
      });
      joined.bind('pusher:member_removed', (m: { id: string }) => forget(m.id));
      joined.bind('changed', ({ by }: { by: string }) => {
        forget(by);
        // The window that did it has already fetched.
        if (by !== me()) onChange();
      });
    }, () => {});
    return () => {
      closed = true;
      close();
      room.current = null;
      timers.forEach((t) => clearTimeout(t));
      setTyping([]);
      setConnected(false);
    };
  }, [key, cluster, channel, onChange]);

  const sayTyping = useCallback(() => {
    if (!room.current?.subscribed || Date.now() - said.current < SAY_MS) return;
    said.current = Date.now();
    room.current.trigger('client-typing', {});
  }, []);
  const saidIt = useCallback(() => { said.current = 0; }, []);
  return { typing: typing.map((t) => t.name), connected, sayTyping, saidIt };
}
