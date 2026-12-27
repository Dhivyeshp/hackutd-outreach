import { useEffect } from 'react';
import { api } from '@/lib/client-api';
import { lookNow } from '@/lib/device';
import type { Live } from '@/lib/live';

/** One for the whole window: every page has its own frame, and connecting again on each click would ask the database each time. */
let open: { channel: string; close: () => void } | null = null;

function listen({ key, cluster, channel }: Live) {
  if (open?.channel === channel) return;
  open?.close();
  let closed = false;
  let disconnect = () => {};
  open = { channel, close: () => { closed = true; disconnect(); } };
  void import('pusher-js').then(({ default: Pusher }) => {
    if (closed) return;
    const pusher = new Pusher(key, {
      cluster,
      enableStats: false,
      channelAuthorization: {
        endpoint: '/api/live',
        transport: 'ajax',
        customHandler: ({ socketId, channelName }, done) => {
          api<{ auth: string }>('/api/live', { body: { socketId, channel: channelName } }).then((pass) => done(null, pass), (e: Error) => done(e, null));
        },
      },
    });
    disconnect = () => pusher.disconnect();
    const mine = pusher.subscribe(channel);
    mine.bind('news', ({ at }: { at: number }) => void lookNow(at));
    // Back after a laptop slept: whatever was said meanwhile never got here.
    mine.bind('pusher:subscription_succeeded', () => void lookNow(Date.now()));
  }, () => { open = null; });
}

/** Hears about tags, approvals and replies the moment they happen, also while the window is closed on a Mac. */
export function useNews(live: Live | null) {
  const { key, cluster, channel } = live ?? {};
  useEffect(() => {
    if (!window.sparkDesktop) return;
    if (key && cluster && channel) return listen({ key, cluster, channel });
    open?.close();
    open = null;
  }, [key, cluster, channel]);
}
