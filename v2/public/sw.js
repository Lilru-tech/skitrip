// Service worker de SkiTrip: solo avisos (Web Push). No guarda nada en caché: la web siempre se carga de la red.
// Cada aviso llega cifrado con { title, body, url, tag }; al tocarlo se abre (o enfoca) SkiTrip en esa pantalla.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' ? data.title : 'SkiTrip';
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : 'Tienes avisos nuevos.',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    data: { url: typeof data.url === 'string' ? data.url : '#/avisos' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const hash = String(event.notification.data?.url ?? '#/avisos');
  const target = new URL(self.registration.scope + (hash.startsWith('#') ? hash : '#/avisos')).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope) && 'focus' in w) { await w.navigate(target).catch(() => null); return w.focus(); }
    }
    return self.clients.openWindow(target);
  })());
});
