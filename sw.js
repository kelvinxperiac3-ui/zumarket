importScripts("./js/version.js");

const VERSION = self.ZUMARKET_VERSION;
const CACHE_NOMBRE = `zumarket-v${VERSION}`;

const ARCHIVOS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icono.svg",
  "./iconos/icono-192.png",
  "./iconos/icono-512.png",
  "./iconos/icono-maskable-512.png",
  "./iconos/apple-touch-icon.png",
  "./css/app.css",
  "./js/version.js",
  "./js/actualizar.js",
  "./js/app.js",
  "./js/buscar.js",
  "./js/carrito.js",
  "./js/cuidado-datos.js",
  "./js/db.js",
  "./js/fotos.js",
  "./js/precios.js",
  "./js/respaldo.js",
  "./js/resumen-calculos.js",
  "./js/semilla.js",
  "./js/ui.js",
  "./js/modulos/vender.js",
  "./js/modulos/productos.js",
  "./js/modulos/compras.js",
  "./js/modulos/resumen.js",
  "./js/modulos/ajustes.js",
  "./datos/productos-iniciales.json"
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches.open(CACHE_NOMBRE).then((cache) =>
      cache.addAll(ARCHIVOS.map((url) => new Request(url, { cache: "no-cache" })))
    )
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nombres) =>
        Promise.all(
          nombres
            .filter((nombre) => nombre !== CACHE_NOMBRE)
            .map((nombre) => caches.delete(nombre))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (evento) => {
  if (evento.data && evento.data.tipo === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (evento) => {
  if (evento.request.method !== "GET") return;

  const url = new URL(evento.request.url);
  if (url.origin !== self.location.origin) return;

  evento.respondWith(
    caches.match(evento.request, { cacheName: CACHE_NOMBRE }).then((respuestaCache) => {
      if (respuestaCache) return respuestaCache;
      return fetch(evento.request)
        .then((respuestaRed) => {
          if (respuestaRed && respuestaRed.status === 200) {
            const copia = respuestaRed.clone();
            caches.open(CACHE_NOMBRE).then((cache) => {
              cache.put(evento.request, copia);
            });
          }
          return respuestaRed;
        })
        .catch(() => {
          if (evento.request.mode === "navigate") {
            return caches.match("./index.html", { cacheName: CACHE_NOMBRE });
          }
          return new Response("Sin conexión", { status: 503 });
        });
    })
  );
});
