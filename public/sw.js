// Lets phones install KontraBand to the home screen. Everything still comes from the server (nothing is cached).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
