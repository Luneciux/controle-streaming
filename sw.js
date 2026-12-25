/**
 * Guarda a página hospedada, para ela abrir sem internet e com o notebook desligado.
 * Depois de mudar um arquivo da lista, rode "npm run versao": sem a versão nova, os celulares ficam com o antigo.
 */
const VERSAO = 'b859f8375e0f';
const ARQUIVOS = [
  'index.html', 'estilo.css', 'app.js', 'casa.js', 'catalogo.js', 'comum.js', 'consultas.js',
  'celular/base.js', 'celular/catalogo.js', 'celular/conexao.js', 'celular/guarda.js', 'celular/listas.js',
  'celular/local.js', 'celular/perfis.js', 'celular/player.js', 'celular/titulo.js',
  'fontes/texto.woff2', 'manifesto.webmanifest', 'icones/192.png', 'icones/512.png',
];
const APP = `app-${VERSAO}`;
const CATALOGO = 'catalogo'; // últimas respostas do TMDB, para quando faltar internet
const IMAGENS = 'imagens';
const LIMITES = { [CATALOGO]: 400, [IMAGENS]: 500 };

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const guarda = await caches.open(APP);
    await guarda.addAll(ARQUIVOS.map((a) => new Request(a, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    for (const nome of await caches.keys()) if (nome.startsWith('app-') && nome !== APP) await caches.delete(nome);
    await self.clients.claim();
  })());
});

async function guardar(nome, pedido, resposta) {
  const guarda = await caches.open(nome);
  await guarda.put(pedido, resposta);
  const chaves = await guarda.keys();
  for (const velha of chaves.slice(0, Math.max(0, chaves.length - LIMITES[nome]))) await guarda.delete(velha);
}

async function imagem(evento) {
  const salva = await caches.match(evento.request.url, { cacheName: IMAGENS });
  if (salva) return salva;
  // Com CORS dá para guardar sem ocupar espaço demais. Se o site recusar, vale o pedido normal.
  const resposta = await fetch(evento.request.url, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(evento.request));
  if (resposta.ok) evento.waitUntil(guardar(IMAGENS, evento.request.url, resposta.clone()).catch(() => {}));
  return resposta;
}

/** Internet primeiro. O token vai em um cabeçalho e não fica no nome do que é guardado. */
async function catalogo(evento) {
  try {
    const resposta = await fetch(evento.request);
    if (resposta.ok) evento.waitUntil(guardar(CATALOGO, evento.request.url, resposta.clone()).catch(() => {}));
    return resposta;
  } catch (erro) {
    const salva = await caches.match(evento.request.url, { cacheName: CATALOGO });
    if (salva) return salva;
    throw erro;
  }
}

self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);
  if (evento.request.method !== 'GET') return;
  if (url.hostname === 'image.tmdb.org') evento.respondWith(imagem(evento));
  else if (url.hostname === 'api.themoviedb.org') evento.respondWith(catalogo(evento));
  else if (url.origin === location.origin) {
    // O pedido ao notebook não passa por aqui: a permissão de rede local é da página.
    const pedido = evento.request.mode === 'navigate' ? 'index.html' : evento.request;
    evento.respondWith(caches.match(pedido, { cacheName: APP, ignoreSearch: true }).then((r) => r ?? fetch(evento.request)));
  }
});
