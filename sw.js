/* Service worker: permite abrir el conversor sin conexión.
 * Archivos de la página: primero caché, se renuevan en segundo plano.
 * Datos (API): primero red; si falla, la última respuesta guardada.
 * Al cambiar archivos, sube el número de VERSION para renovar la caché.
 */
const VERSION = "conversor-v4";
const ARCHIVOS = [
  "./",
  "index.html",
  "aviso-legal.html",
  "assets/styles.css?v=4",
  "assets/app.js?v=4",
  "assets/transporte.js?v=4",
  "assets/jspdf.umd.min.js",
  "assets/logo.svg",
  "assets/icon-192.png",
  "manifest.webmanifest"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const esDato = url.pathname.includes("/api/") || url.hostname === "mindicador.cl" || url.hostname === "api.frankfurter.dev";

  if (esDato) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copia));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || Response.error()))
    );
    return;
  }

  if (url.origin === location.origin) {
    e.respondWith(
      caches.match(req).then((guardado) => {
        const red = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copia = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copia));
            }
            return res;
          })
          .catch(() => guardado);
        return guardado || red;
      })
    );
  }
});
