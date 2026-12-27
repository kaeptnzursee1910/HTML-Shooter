"use strict";
/* Netz zuerst (Updates kommen sofort an), Cache als Rückfall für offline. */
const CACHE = "htmlshooter-v118";
const FILES = ["./", "index.html", "manifest.webmanifest", "vendor/three.min.js", "vendor/peerjs.min.js",
  "js/core.js", "js/audio.js", "js/effects.js", "js/world.js", "js/island.js", "js/stream.js", "js/items3d.js", "js/outfits.js", "js/arenas.js", "js/weapons.js", "js/enemies.js", "js/vehicles.js",
  "js/player.js", "js/items.js", "js/survival.js", "js/inventory.js", "js/survival_world.js", "js/survival_life.js", "js/ui.js", "js/map.js", "js/chat.js", "js/net.js", "js/rounds.js", "js/match.js", "js/touch.js", "js/device.js", "js/main.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
