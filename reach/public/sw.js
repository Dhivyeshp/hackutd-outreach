// Shows notifications and opens the right page when one is clicked. It keeps no copies of pages or emails.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let push = {};
  try {
    push = e.data.json();
  } catch {
    // Nothing readable came with it. Browsers still require something to be shown.
  }
  e.waitUntil(
    self.registration.showNotification(push.title || 'SPARK', {
      body: push.body || 'Something new is waiting for you',
      tag: push.tag || 'spark',
      renotify: true,
      icon: '/icons/192.png',
      badge: '/icons/badge.png',
      data: { url: push.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
      const already = open.find((c) => c.url === url.href);
      if (already) return already.focus();
      // A new window rather than taking over one where someone may be halfway through a reply.
      return self.clients.openWindow(url.href);
    }),
  );
});
