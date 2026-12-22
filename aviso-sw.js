// Solo muestra los avisos del taller. No guarda páginas ni toca el resto del sitio.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sin texto */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Taller', {
    body: d.body || 'Tienes un mensaje nuevo.',
    icon: 'assets/taller-192.png',
    tag: 'taller',
    renotify: true
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => new URL(c.url).pathname.endsWith('/taller.html'));
    return open ? open.focus() : self.clients.openWindow('taller.html');
  })());
});
