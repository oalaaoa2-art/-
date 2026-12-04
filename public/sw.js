/* Реактор: минимальный service worker — приложение ставится на телефон как обычное.
   Кэша нет специально: любая правка на сайте видна сразу после обновления. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
