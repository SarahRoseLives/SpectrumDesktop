self.addEventListener('install', () => {
	self.skipWaiting();
});

self.addEventListener('activate', (event) => {
	event.waitUntil(self.clients.claim());
});

// Keeps the app installable as a PWA without caching authenticated shell state.
self.addEventListener('fetch', () => {});
