/* Caderno de Ferro · service worker
   Guarda o app no aparelho para abrir sem internet. Os dados de treino NÃO
   passam por aqui: ficam no localStorage do navegador.
   Ao publicar uma versão nova do index.html, troque o número do CACHE. */
const CACHE = "cdf-v8";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png"];
/* A rede pode ficar pendente sem rejeitar a conexão (inclusive no localhost).
   Após quatro segundos, liberar a navegação pela cópia já instalada. */
const REDE_LIMITE_MS = 4000;

function buscarComPrazo(req){
  const abortar = new AbortController();
  let relogio;
  const prazo = new Promise((_, rejeitar) => {
    relogio = setTimeout(() => {
      abortar.abort();
      rejeitar(new Error("Tempo máximo de rede excedido."));
    }, REDE_LIMITE_MS);
  });
  return Promise.race([fetch(req, { signal: abortar.signal }), prazo])
    .finally(() => clearTimeout(relogio));
}

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

// Apaga só caches antigos do próprio Caderno; a Mesa, no mesmo site, tem os seus.
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("cdf-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro para o próprio app (pega a versão nova quando há internet),
// cache como reserva; fontes externas, cache primeiro.
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(
      buscarComPrazo(req)
        .then(r => {
          if (r.ok) {
            const copia = r.clone();
            caches.open(CACHE).then(c => c.put(req, copia)).catch(() => {});
          }
          return r;
        })
        .catch(async () => {
          const guardado = await caches.match(req);
          if (guardado) return guardado;
          /* Um erro em /mesa/ não pode devolver o HTML do Caderno, nem
             um recurso ausente pode receber HTML no lugar de JS/imagem. */
          const caminhoMesa = new URL("mesa/", self.registration.scope).pathname;
          if (req.mode === "navigate" && !url.pathname.startsWith(caminhoMesa)) {
            return (await caches.match("./index.html")) || Response.error();
          }
          return Response.error();
        })
    );
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then(r => r || fetch(req).then(resp => { const copia = resp.clone(); caches.open(CACHE).then(c => c.put(req, copia)); return resp; }))
    );
  }
});
