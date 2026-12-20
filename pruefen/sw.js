// Service Worker: legt die App-Dateien im Browser ab, damit die App ohne Internet startet.
// Erst Netz, dann Ablage: Mit Internet kommt immer die neueste Fassung, ohne Internet die gespeicherte.
// Konti-Fotos kommen von der Konti-Website und werden nicht abgelegt.
var ABLAGE = "konti-lernen-2026-12-21-1-pruef";
var DATEIEN = ["./", "./index.html", "./style.css", "./app.js", "./karten.js", "./zeichnungen.js",
  "./manifest.webmanifest", "./icon-180.png", "./icon-512.png"];

self.addEventListener("install", function (ev) {
  ev.waitUntil(caches.open(ABLAGE).then(function (c) { return c.addAll(DATEIEN); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (ev) {
  ev.waitUntil(caches.keys().then(function (namen) {
    return Promise.all(namen.filter(function (n) { return n !== ABLAGE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== self.location.origin) return;
  ev.respondWith(
    fetch(ev.request).then(function (antwort) {
      if (antwort && antwort.ok) { var kopie = antwort.clone(); caches.open(ABLAGE).then(function (c) { c.put(ev.request, kopie); }); }
      return antwort;
    }).catch(function () {
      return caches.match(ev.request, { ignoreSearch: true }).then(function (r) { return r || caches.match("./index.html"); });
    })
  );
});
