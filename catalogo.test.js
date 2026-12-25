import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { criarAchados } from './achados.js';
import { criarCatalogo } from './catalogo.js';
import { lerChaves } from './chaves.js';
import { criarDisponibilidade, LIMITE_MENSAL, linksPara } from './disponibilidade.js';
import { criarPonte } from './ponte.js';
import { criarServidor } from './servidor.js';

// Nenhum teste usa a internet: "buscar" devolve estas respostas simuladas.
const TOKEN = 'token-tmdb-secreto';
const MOTN = 'chave-motn-secreta';
const CHAVE = 'c'.repeat(32);
const DIA = 24 * 60 * 60 * 1000;

const opcao = (id, type, link, extra = {}) => ({ service: { id, name: id.toUpperCase() }, type, link, ...extra });
const SERIE = {
  streamingOptions: { br: [
    opcao('netflix', 'subscription', 'https://www.netflix.com/title/1', { videoLink: 'https://www.netflix.com/watch/1' }),
    opcao('netflix', 'subscription', 'https://www.netflix.com/title/1', { quality: 'uhd' }),
    opcao('hbo', 'subscription', 'https://play.hbomax.com/show/1'),
    opcao('prime', 'rent', 'https://www.primevideo.com/detail/1'),
    opcao('prime', 'addon', 'https://www.primevideo.com/detail/2', { addon: { name: 'Canal X' } }),
    opcao('crunchyroll', 'subscription', 'https://crunchyroll.exemplo.com/1'),
    opcao('apple', 'buy', 'https://tv.apple.com/1'),
  ] },
  seasons: [{ title: 'Season 1', episodes: [
    { title: 'One - 2', streamingOptions: { br: [opcao('netflix', 'subscription', 'https://www.netflix.com/watch/101')] } },
    { title: 'Two', streamingOptions: {} },
  ] }],
};
const TMDB = {
  'watch/providers/movie': { results: [
    { provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg' },
    { provider_id: 119, provider_name: 'Amazon Prime Video' },
    { provider_id: 999, provider_name: 'HBO Max Amazon Channel' },
  ] },
  'discover/movie': { total_pages: 2, results: [
    { id: 10, title: '<b>Filme</b>', release_date: '2020-01-02', poster_path: '/abc.jpg' },
    { id: 11, title: 'Outro', release_date: '', poster_path: '//ruim.exemplo/x.jpg' },
  ] },
  'search/multi': { total_pages: 1, results: [
    { id: 1, media_type: 'tv', name: 'Série', first_air_date: '2016-07-15' },
    { id: 2, media_type: 'person', name: 'Pessoa' },
  ] },
  'tv/1': {
    id: 1, name: 'Série', first_air_date: '2016-07-15', overview: 'Sinopse', genres: [{ id: 1, name: 'Action & Adventure' }], credits: { cast: [{ name: 'Atriz', character: 'Ela', profile_path: '/a.jpg' }] }, seasons: [{ season_number: 1, name: 'Temporada 1', episode_count: 2 }],
    'watch/providers': { results: { BR: { flatrate: [{ provider_name: 'Netflix' }] } } },
  },
  'tv/1/season/1': { episodes: [{ episode_number: 1, name: 'One -II-', still_path: '/e1.jpg', runtime: 48 }, { episode_number: 2, name: 'Two' }] },
};

let pasta;
let relogio;
let pedidos;
let statusMotn;
let chaves;
let servidor;
let ponte;
let disponibilidade;
const abertos = [];

async function buscar(url, { headers }) {
  url = new URL(url);
  pedidos.push({ url, headers });
  if (url.hostname === 'api.movieofthenight.com') {
    return new Response(JSON.stringify(SERIE), { status: statusMotn });
  }
  assert.equal(url.hostname, 'api.themoviedb.org');
  const dados = TMDB[url.pathname.replace('/3/', '')];
  return new Response(JSON.stringify(dados ?? {}), { status: dados ? 200 : 404 });
}
const pedidosMotn = () => pedidos.filter((p) => p.url.hostname === 'api.movieofthenight.com');

before(async () => {
  pasta = await mkdtemp(path.join(tmpdir(), 'controle-'));
});
after(() => rm(pasta, { recursive: true, force: true }));

beforeEach(async (t) => {
  relogio = Date.UTC(2026, 11, 24);
  pedidos = [];
  statusMotn = 200;
  chaves = { TMDB_TOKEN: TOKEN, MOTN_KEY: MOTN };
  abertos.length = 0;
  const comum = { buscar, chaves: async () => chaves, agora: () => relogio };
  disponibilidade = criarDisponibilidade({ ...comum, pasta: await mkdtemp(path.join(pasta, 't-')) });
  servidor?.close();
  ponte = criarPonte({ controle: { executar: async () => {} }, arquivo: path.join(await mkdtemp(path.join(pasta, 'p-')), 'opcoes.json') });
  servidor = criarServidor({
    ponte, chave: CHAVE, abrir: async (l) => { abertos.push(l); }, catalogo: criarCatalogo(comum), disponibilidade,
    achados: criarAchados({ arquivo: path.join(await mkdtemp(path.join(pasta, 'a-')), 'achados.json') }),
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
});
after(() => servidor.close());

async function api(caminho, corpo, chave = CHAVE) {
  const res = await fetch(`http://127.0.0.1:${servidor.address().port}/c/${chave}/api/${caminho}`, {
    ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }), headers: { Connection: 'close' },
  });
  const texto = await res.text();
  assert.ok(!texto.includes(TOKEN) && !texto.includes(MOTN), 'a resposta não pode conter chaves');
  return { status: res.status, dados: JSON.parse(texto) };
}

test('lê o .env com aspas, BOM e quebras do Windows', async () => {
  const arquivo = path.join(pasta, 'exemplo.env');
  await writeFile(arquivo, '\uFEFFTMDB_TOKEN= "abc=" \r\nMOTN_KEY=xyz\r\nOUTRA=1\r\n');
  assert.deepEqual(await lerChaves(arquivo), { TMDB_TOKEN: 'abc=', MOTN_KEY: 'xyz' });
  assert.deepEqual(await lerChaves(path.join(pasta, 'nao-existe')), { TMDB_TOKEN: '', MOTN_KEY: '' });
});

test('sem chaves, explica o que falta; ao preencher, funciona sem reiniciar', async () => {
  chaves = { TMDB_TOKEN: '', MOTN_KEY: '' };
  const semTmdb = await api('populares?tipo=movie');
  assert.equal(semTmdb.status, 503);
  assert.match(semTmdb.dados.erro, /TMDB_TOKEN/);
  assert.match((await api('open', { tipo: 'tv', id: 1, service: 'netflix' })).dados.erro, /MOTN_KEY/);
  assert.equal(pedidos.length, 0);
  chaves = { TMDB_TOKEN: TOKEN, MOTN_KEY: MOTN };
  assert.equal((await api('populares?tipo=movie')).status, 200);
});

test('populares usa os ids do Brasil, só dos quatro streamings', async () => {
  const { dados } = await api('populares?tipo=movie&pagina=1');
  assert.deepEqual(dados.itens[0], { tipo: 'movie', id: 10, titulo: '<b>Filme</b>', ano: '2020', poster: '/abc.jpg', fundo: null, nota: null });
  assert.equal(dados.itens[1].poster, null);
  assert.equal(dados.temMais, true);
  const { url, headers } = pedidos.at(-1);
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(url.searchParams.get('with_watch_providers'), '8|119');
  assert.equal(url.searchParams.get('watch_region'), 'BR');
  await api('populares?tipo=movie&streaming=netflix');
  assert.equal(pedidos.at(-1).url.searchParams.get('with_watch_providers'), '8');
});

test('busca devolve só filmes e séries', async () => {
  const { dados } = await api('busca?q=s%C3%A9rie');
  assert.deepEqual(dados.itens.map((i) => i.id), [1]);
});

test('abrir o título gasta 0, o primeiro play gasta 1 e outro episódio gasta 0', async () => {
  const gasto = async () => (await api('uso')).dados.consultas;
  const { dados: titulo } = await api('titulo/tv/1');
  assert.deepEqual(titulo.reproduzir, [{ id: 'netflix', nome: 'Netflix' }]);
  assert.deepEqual((await api('onde/tv/1')).dados, { salvo: false, achados: [] });
  assert.equal((await api('temporada/1/1')).dados[0].reproduzir, null);
  assert.equal(await gasto(), 0);
  const play = (episodio) => api('open', { tipo: 'tv', id: 1, service: 'netflix', temporada: 1, episodio });
  await Promise.all([play(1), play(1)]);
  assert.equal(await gasto(), 1);
  assert.equal((await play(2)).dados.proprio, false);
  assert.equal((await api('onde/tv/1')).dados.salvo, true);
  assert.equal(await gasto(), 1);
  assert.equal(pedidosMotn().length, 1);
  assert.equal((await api('open', { tipo: 'tv', id: 1, service: 'netflix', temporada: 1, episodio: 99 })).status, 404);
  assert.equal((await api('uso')).dados.plano, 1000);
});

test('filme: vale 30 dias, com Atualizar link depois de 7', async () => {
  const atualizar = () => api('atualizar', { tipo: 'movie', id: 10 });
  assert.equal((await atualizar()).status, 409);
  await api('open', { tipo: 'movie', id: 10, service: 'netflix' });
  assert.equal((await api('onde/movie/10')).dados.podeAtualizar, false);
  assert.equal((await atualizar()).status, 409);
  relogio += 8 * DIA;
  assert.equal((await api('onde/movie/10')).dados.podeAtualizar, true);
  await api('open', { tipo: 'movie', id: 10, service: 'netflix' });
  assert.equal(pedidosMotn().length, 1);
  assert.equal((await atualizar()).status, 200);
  assert.equal(pedidosMotn().length, 2);
  relogio += 30 * DIA;
  assert.equal((await api('onde/movie/10')).dados.salvo, false);
  await api('open', { tipo: 'movie', id: 10, service: 'netflix' });
  assert.equal(pedidosMotn().length, 3);
  assert.equal((await api('atualizar', { tipo: 'tv', id: 1 })).status, 400);
});

test('link vencido ainda serve quando a fonte falha', async () => {
  await disponibilidade.obter('tv', 1);
  relogio += 8 * DIA;
  statusMotn = 500;
  assert.equal((await api('open', { tipo: 'tv', id: 1, service: 'netflix' })).status, 200);
});

test('onde assistir separa o que toca do que é só informação', async () => {
  await disponibilidade.obter('tv', 1);
  const { dados } = await api('onde/tv/1');
  assert.deepEqual(dados.reproduzir.map((s) => s.id), ['netflix', 'hbo']);
  assert.deepEqual(dados.outros.map((o) => `${o.nome} ${o.oferta}`),
    ['PRIME rent', 'PRIME addon', 'CRUNCHYROLL subscription', 'APPLE buy']);
  const { url, headers } = pedidosMotn()[0];
  assert.equal(url.pathname + url.search, '/v4/shows/tv/1?country=br&series_granularity=episode');
  assert.equal(headers['X-API-Key'], MOTN);
});

test('reproduz pelo link salvo: título, episódio e série como reserva', async () => {
  await api('open', { tipo: 'tv', id: 1, service: 'netflix' });
  const direto = await api('open', { tipo: 'tv', id: 1, service: 'netflix', temporada: 1, episodio: 1 });
  const reserva = await api('open', { tipo: 'tv', id: 1, service: 'hbo', temporada: 1, episodio: 2 });
  assert.equal(direto.dados.proprio, true);
  assert.equal(reserva.dados.proprio, false);
  assert.deepEqual(abertos, ['https://www.netflix.com/watch/1', 'https://www.netflix.com/watch/101', 'https://play.hbomax.com/show/1']);
  assert.equal((await api('open', { tipo: 'tv', id: 1, service: 'crunchyroll' })).status, 404);
  assert.equal(pedidosMotn().length, 1);
});

test('confere o episódio pelo título e, na dúvida, abre a página da série', () => {
  const ep = (titulo, n) => ({ titulo, opcoes: [{ servico: 'netflix', link: `https://www.netflix.com/watch/${n}`, pagina: null }] });
  const dados = {
    opcoes: [{ servico: 'netflix', link: 'https://www.netflix.com/watch/1', pagina: 'https://www.netflix.com/title/1' }],
    temporadas: [
      { numero: 1, episodios: [ep('Alpha', 1), ep('Gamma', 3), ep('Beta', 2), ep('Episode 4', 4), ep('Chapter Five: The Long Name', 5)] },
      { numero: 2, episodios: [ep('Delta', 6), ep('Repetido', 7), ep('Repetido', 8)] },
    ],
  };
  const abre = (temporada, numero, tituloIngles) => linksPara(dados, { temporada, numero, tituloIngles }).netflix;
  const serie = { link: 'https://www.netflix.com/title/1', proprio: false };
  assert.equal(abre(1, 1, 'ALPHA').link, 'https://www.netflix.com/watch/1');
  assert.equal(abre(1, 2, 'Beta').link, 'https://www.netflix.com/watch/2'); // ordem trocada
  assert.equal(abre(1, 6, 'Delta').link, 'https://www.netflix.com/watch/6'); // outra divisão de temporadas
  assert.equal(abre(1, 5, 'Chapter Five: The Long...').link, 'https://www.netflix.com/watch/5');
  assert.deepEqual(abre(1, 4, 'Título de verdade'), serie);
  assert.deepEqual(abre(1, 1, 'Outro'), serie);
  assert.deepEqual(abre(1, 9, 'Repetido'), serie);
  assert.deepEqual(abre(1, 1, ''), serie);
});

test('link de vídeo do Prime vira o formato que mantém o autoplay', async () => {
  const prime = opcao('prime', 'subscription', 'https://app.primevideo.com/detail?gti=amzn1.dv.gti.ab-1',
    { videoLink: 'https://app.primevideo.com/detail?gti=amzn1.dv.gti.ab-1&action=play' });
  const d = criarDisponibilidade({
    buscar: async () => new Response(JSON.stringify({ streamingOptions: { br: [prime] } })),
    chaves: async () => chaves, pasta: await mkdtemp(path.join(pasta, 'prime-')),
  });
  const [salva] = (await d.obter('movie', 1)).opcoes;
  assert.equal(salva.link, 'https://www.primevideo.com/detail/amzn1.dv.gti.ab-1?autoplay=1');
  assert.equal(salva.pagina, 'https://app.primevideo.com/detail?gti=amzn1.dv.gti.ab-1');
});

test('episódios indicam quais têm link próprio e não gastam consulta', async () => {
  await disponibilidade.obter('tv', 1);
  const { dados } = await api('temporada/1/1');
  assert.deepEqual(dados[0].reproduzir.map((s) => [s.id, s.proprio]), [['netflix', true], ['hbo', false]]);
  assert.deepEqual(dados[1].reproduzir.map((s) => [s.id, s.proprio]), [['netflix', false], ['hbo', false]]);
});

test('se a fonte de links falha, o catálogo continua', async () => {
  statusMotn = 500;
  assert.equal((await api('open', { tipo: 'tv', id: 1, service: 'netflix' })).status, 502);
  assert.deepEqual(abertos, []);
  const { status, dados } = await api('titulo/tv/1');
  assert.equal(status, 200);
  assert.deepEqual(dados.reproduzir, [{ id: 'netflix', nome: 'Netflix' }]);
});

test('guarda links por 7 dias, inclusive de título desconhecido, e junta pedidos iguais', async () => {
  await Promise.all([1, 2, 3].map(() => disponibilidade.obter('tv', 1)));
  assert.equal(pedidosMotn().length, 1);
  relogio += 7 * DIA - 1;
  await disponibilidade.obter('tv', 1);
  assert.equal(pedidosMotn().length, 1);
  relogio += 1;
  await disponibilidade.obter('tv', 1);
  assert.equal(pedidosMotn().length, 2);
  statusMotn = 404;
  assert.deepEqual((await disponibilidade.obter('movie', 5)).opcoes, []);
  await disponibilidade.obter('movie', 5);
  assert.equal(pedidosMotn().length, 3);
});

test('para em 950 consultas no mês, mesmo com pedidos ao mesmo tempo, e zera no mês seguinte', async () => {
  const dir = await mkdtemp(path.join(pasta, 'uso-'));
  const arquivo = path.join(dir, 'uso-motn.json');
  await writeFile(arquivo, JSON.stringify({ mes: '2026-12', consultas: LIMITE_MENSAL - 2 }));
  const d = criarDisponibilidade({ buscar, chaves: async () => chaves, agora: () => relogio, pasta: dir });
  const res = await Promise.allSettled([1, 2, 3, 4].map((id) => d.obter('movie', id)));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 2);
  assert.match(res.find((r) => r.status === 'rejected').reason.message, /limite/);
  assert.equal(pedidosMotn().length, 2);
  relogio = Date.UTC(2027, 0, 1);
  await d.obter('movie', 9);
  assert.deepEqual(JSON.parse(await readFile(arquivo, 'utf8')), { mes: '2027-01', consultas: 1 });
});

test('valida parâmetros e exige a chave', async () => {
  for (const ruim of ['populares?tipo=x', 'populares?tipo=movie&streaming=globo', 'populares?tipo=movie&streaming=constructor',
    'populares?tipo=movie&pagina=0', 'busca?q=', 'titulo/tv/abc', 'titulo/tv/1%2F..', 'onde/person/1', 'temporada/1/-1']) {
    assert.equal((await api(ruim)).status, 400, ruim);
  }
  assert.equal((await api('open', { tipo: 'tv', id: '../1', service: 'netflix' })).status, 400);
  assert.equal((await api('open', { tipo: 'tv', id: 1, service: 'netflix', temporada: 1 })).status, 400);
  assert.equal((await api('nada')).status, 404);
  assert.equal((await api('onde/tv/1', null, 'd'.repeat(32))).status, 403);
  assert.equal(pedidos.length, 0);
});

test('fontes discordam: sem link direto, abre a busca do streaming com o título do catálogo', async () => {
  const res = await api('buscar', { tipo: 'tv', id: 1, service: 'disney' });
  assert.equal(res.status, 200);
  assert.equal(res.dados.comTitulo, false);
  assert.equal((await api('buscar', { tipo: 'tv', id: 1, service: 'netflix' })).dados.comTitulo, true);
  assert.deepEqual(abertos, ['https://www.disneyplus.com/home', 'https://www.netflix.com/search?q=S%C3%A9rie']);
  assert.equal((await api('buscar', { tipo: 'tv', id: 1, service: 'globo' })).status, 400);
  assert.equal(pedidosMotn().length, 0);
});

test('procurar nos meus streamings gasta 1 consulta e salva', async () => {
  assert.equal((await api('links', { tipo: 'tv', id: 1 })).status, 200);
  assert.equal((await api('onde/tv/1')).dados.salvo, true);
  await api('links', { tipo: 'tv', id: 1 });
  assert.equal(pedidosMotn().length, 1);
});

test('logos, elenco, gêneros em português e imagem dos episódios não gastam consulta', async () => {
  const { netflix, prime } = (await api('logos')).dados;
  assert.deepEqual([netflix, prime], ['/n.jpg', null]);
  const { elenco, generos } = (await api('titulo/tv/1')).dados;
  assert.deepEqual([elenco, generos], [[{ nome: 'Atriz', personagem: 'Ela', foto: '/a.jpg' }], ['Ação e aventura']]);
  const [um, dois] = (await api('temporada/1/1')).dados;
  assert.deepEqual([um.imagem, um.duracao, dois.imagem, dois.duracao], ['/e1.jpg', 48, null, null]);
  assert.equal(pedidosMotn().length, 0);
});

test('filme cujo link é só a página do título começa a tocar nos quatro streamings', async () => {
  const id = '387ff19b-87e5-44c8-bf97-f67e5f614a8c';
  const paginas = {
    netflix: ['https://www.netflix.com/title/81234567', 'https://www.netflix.com/watch/81234567'],
    prime: ['https://app.primevideo.com/detail?gti=amzn1.dv.gti.ab-1', 'https://www.primevideo.com/detail/amzn1.dv.gti.ab-1?autoplay=1'],
    hbo: [`https://play.hbomax.com/movie/${id}`],
    disney: [`https://www.disneyplus.com/browse/entity-${id}`],
  };
  const antes = SERIE.streamingOptions.br;
  const pedidosDePlay = [];
  const { assistirNaPagina } = ponte;
  ponte.assistirNaPagina = (p) => { pedidosDePlay.push(p); return assistirNaPagina(p); };
  TMDB['movie/50'] = { id: 50, title: 'Filme', original_title: 'Movie' };
  SERIE.streamingOptions.br = Object.entries(paginas).map(([servico, [link]]) => opcao(servico, 'subscription', link));
  try {
    for (const service of Object.keys(paginas)) assert.equal((await api('open', { tipo: 'movie', id: 50, service })).status, 200, service);
  } finally {
    SERIE.streamingOptions.br = antes;
    delete TMDB['movie/50'];
  }
  assert.deepEqual(abertos, Object.values(paginas).map((p) => p.at(-1)));
  // Netflix e Prime abrem o vídeo direto. Na HBO e no Disney+, a extensão aperta o botão.
  assert.deepEqual(pedidosDePlay, ['hbo', 'disney'].map((servico) => ({ tipo: 'movie', id: 50, servico, alvo: id, nomes: ['Filme', 'Movie'] })));
});
