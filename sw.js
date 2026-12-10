const APP_URL = new URL('./index.html', self.location).href;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (error) { payload = { body: event.data ? event.data.text() : '' }; }

  const reportTag = payload.tag || 'new-report';
  const options = {
    body: payload.body || '新しい寝落ち報告があります。',
    icon: './icon.svg',
    badge: './icon.svg',
    tag: reportTag,
    renotify: true,
    data: { url: payload.url || APP_URL },
  };

  event.waitUntil((async () => {
    await self.registration.showNotification(payload.title || '寝落ち報告', options);
    if ('setAppBadge' in navigator) await navigator.setAppBadge(1).catch(() => {});
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {});

  const targetUrl = new URL(event.notification.data?.url || APP_URL, self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (client.url === targetUrl && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(targetUrl);
  })());
});
