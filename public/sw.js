// Service Worker minimalista exclusivo para notificaciones nativas (Android Chrome / Desktop).
// No intercepta peticiones fetch ni cachea assets para evitar conflictos con navegadores o actualizaciones.

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetTab =
    event.notification && event.notification.data && event.notification.data.targetTab
      ? String(event.notification.data.targetTab)
      : 'notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'TUKIOSCO_OPEN_NOTIF_TAB', targetTab });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
      return undefined;
    })
  );
});
