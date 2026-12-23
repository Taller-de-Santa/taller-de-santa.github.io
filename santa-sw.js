// Avisos de Santa. No guarda páginas ni cambia cómo carga la app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sin texto */ }
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const here = all.some((c) => c.visibilityState === 'visible' && !c.url.includes('/taller.html'));
    const looking = here && !d.always;
    await self.registration.showNotification(d.title || '🎅 Santa', {
      body: d.body || 'Tengo algo para ti. ¡Entra a verlo!',
      icon: 'assets/icon-192.png',
      tag: 'santa',
      renotify: !looking,
      silent: looking
    });
    // Si ya está en la app, allí suenan las campanas: el aviso sobra.
    if (looking) (await self.registration.getNotifications({ tag: 'santa' })).forEach((n) => n.close());
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => !c.url.includes('/taller.html'));
    return open ? open.focus() : self.clients.openWindow('./');
  })());
});
