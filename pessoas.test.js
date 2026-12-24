import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { criarCatalogo } from './catalogo.js';
import { criarPessoas } from './pessoas.js';
import { criarPonte, ORIGEM_EXTENSAO } from './ponte.js';
import { criarServidor } from './servidor.js';

const CHAVE = 'b'.repeat(32);
const FOTO = '/abc.jpg';
let base;
let arquivo;
let servidor;
let ponte;
let pedidos;
let relogio = 0;

/** TMDB de mentira. Séries: 21 é livre, 22 é 16 anos e 23 não tem classificação. */
async function buscar(url) {
  const u = new URL(url);
  assert.equal(u.hostname, 'api.themoviedb.org', 'nada aqui pode consultar a MOTN');
  pedidos.push(u);
  const p = u.pathname.replace('/3/', '');
  const id = Number(p.split('/')[1]);
  const item = (n) => ({ id: n, title: `Título ${n}`, name: `Título ${n}`, poster_path: `/p${n}.jpg` });
  let d;
  if (p.startsWith('watch/providers')) d = { results: [{ provider_id: 8, provider_name: 'Netflix' }] };
  else if (p.startsWith('discover')) d = { total_pages: 9, total_results: 170, results: u.searchParams.get('page') === '1' ? [21, 22, 23].map(item) : [] };
  else if (p.startsWith('search/keyword')) d = { results: [{ id: 1, name: 'christmas party' }, { id: 77, name: 'christmas' }] };
  else if (p.endsWith('recommendations')) d = { results: [1, 2, 3, 31, 32].map(item) };
  else {
    const br = { 21: p.startsWith('tv') ? 'L' : null, 22: 'A16' }[id];
    d = { ...item(id), release_dates: { results: id === 21 ? [{ iso_3166_1: 'BR', release_dates: [{ certification: 'L' }, { certification: '12' }] }] : [] }, content_ratings: { results: br ? [{ iso_3166_1: 'BR', rating: br }] : [{ iso_3166_1: 'US', rating: 'TV-Y' }] },
      'watch/providers': { results: { BR: id === 32 ? {} : { flatrate: [{ provider_name: 'Netflix' }] } } } };
  }
  return new Response(JSON.stringify(d));
}

before(async () => { base = await mkdtemp(path.join(tmpdir(), 'pessoas-')); });
after(async () => { servidor.close(); await rm(base, { recursive: true, force: true }); });
beforeEach(async () => {
  pedidos = [];
  arquivo = path.join(await mkdtemp(path.join(base, 't-')), 'pessoas.json');
  servidor?.close();
  const pessoas = criarPessoas({ arquivo, agora: () => (relogio += 1000) });
  const controle = { executar: async () => {} };
  ponte = criarPonte({ controle, arquivo: path.join(path.dirname(arquivo), 'opcoes.json') });
  servidor = criarServidor({
    ponte, chave: CHAVE, abrir: async () => {}, controle,
    pessoas, catalogo: criarCatalogo({ assinados: pessoas.assinados, buscar, chaves: async () => ({ TMDB_TOKEN: 'x' }) }),
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
});

async function api(caminho, corpo) {
  const res = await fetch(`http://127.0.0.1:${servidor.address().port}/c/${CHAVE}/${caminho}`, {
    ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }), headers: { Connection: 'close' },
  });
  const tipo = res.headers.get('content-type');
  return { status: res.status, tipo, dados: tipo.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
}
const perfil = async (nome) => (await api('api/perfil', { nome, avatar: FOTO })).dados.id;
const lista = async (nome, dono) => (await api('api/lista', { nome, perfil: dono })).dados.id;
const listas = async () => (await api('api/pessoas')).dados.listas;

test('perfis: cria, edita e recusa nome vazio ou foto de fora', async () => {
  assert.deepEqual((await api('api/pessoas')).dados, { streamings: null, perfis: [], listas: [] });
  const id = await perfil('  Ana   Clara ');
  assert.deepEqual((await api('api/pessoas')).dados.perfis, [{ id, nome: 'Ana Clara', avatar: FOTO }]);
  assert.equal((await api('api/perfil', { id, nome: 'Bia', avatar: '/b.png' })).dados.nome, 'Bia');
  for (const ruim of [{ nome: ' ', avatar: FOTO }, { nome: 'x'.repeat(21), avatar: FOTO }, { nome: 'x', avatar: 'https://mal.com/a.jpg' }, { nome: 'x', avatar: 'foto:../../x' }]) {
    assert.equal((await api('api/perfil', ruim)).status, 400);
  }
  assert.equal((await api('api/perfil', { id: 'nada', nome: 'x', avatar: FOTO })).status, 404);
});

test('foto do celular: só JPEG de verdade e pequeno', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 1), Buffer.from([0xff, 0xd9])]);
  const { dados } = await api('api/foto', { jpeg: jpeg.toString('base64') });
  const res = await api(`foto/${dados.avatar.slice(5)}.jpg`);
  assert.equal(res.tipo, 'image/jpeg');
  assert.deepEqual(res.dados, jpeg);
  assert.equal((await api('api/perfil', { nome: 'x', avatar: dados.avatar })).status, 200);
  assert.equal((await api('api/foto', { jpeg: Buffer.from('<script>'.repeat(40)).toString('base64') })).status, 400);
  assert.equal((await api('api/foto', { jpeg: 'A'.repeat(300_000) })).status, 413);
  assert.equal((await api('foto/0000000000000000.jpg')).status, 404);
  assert.equal((await api('foto/..%2Fpessoas.json')).status, 404);
});

test('listas: guarda quem criou e quem pôs, e só quem criou renomeia ou apaga', async () => {
  const [eu, ela] = [await perfil('Eu'), await perfil('Ela')];
  const id = await lista('Natal', eu);
  await api('api/lista/item', { lista: id, perfil: ela, tipo: 'movie', id: 1, dentro: true });
  await api('api/lista/item', { lista: id, perfil: eu, tipo: 'movie', id: 2, dentro: true });
  await api('api/lista/item', { lista: id, perfil: eu, tipo: 'movie', id: 2, dentro: true }); // repetido
  let [l] = await listas();
  assert.equal(l.dono, eu);
  assert.deepEqual(l.itens.map((i) => [i.id, i.titulo, i.por]), [[2, 'Título 2', eu], [1, 'Título 1', ela]]);

  await api('api/lista/item', { lista: id, tipo: 'movie', id: 1, passo: -1 });
  await api('api/lista/item', { lista: id, tipo: 'movie', id: 1, visto: true });
  await api('api/lista/item', { lista: id, tipo: 'movie', id: 2, dentro: false });
  [l] = await listas();
  assert.deepEqual(l.itens.map((i) => [i.id, i.visto]), [[1, true]]);

  assert.equal((await api('api/lista', { id, nome: 'Outra', perfil: ela })).status, 403);
  assert.equal((await api('api/lista/apagar', { id, perfil: ela })).status, 403);
  await api('api/lista/apagar', { id, perfil: eu });
  assert.deepEqual(await listas(), []);
  await api('api/lista/restaurar', { id, perfil: eu });
  assert.equal((await listas())[0].itens.length, 1);
});

test('dois celulares ao mesmo tempo não perdem nada, e há cópia de segurança', async () => {
  const eu = await perfil('Eu');
  const id = await lista('Fila', eu);
  await Promise.all(Array.from({ length: 12 }, (_, n) => api('api/lista/item', { lista: id, perfil: eu, tipo: 'movie', id: n + 1, dentro: true })));
  assert.equal((await listas())[0].itens.length, 12);
  assert.equal(JSON.parse(await readFile(`${arquivo}.bak`, 'utf8')).listas[0].itens.length, 11);
});

test('arquivo estragado não é apagado por uma gravação nova', async () => {
  await writeFile(arquivo, '{ pela metade');
  assert.equal((await api('api/perfil', { nome: 'x', avatar: FOTO })).status, 500);
  assert.equal(await readFile(arquivo, 'utf8'), '{ pela metade');
});

test('recomendações: com motivo, só o que está nos streamings e sem repetir', async () => {
  const [eu, ela] = [await perfil('Eu'), await perfil('Ela')];
  assert.deepEqual((await api(`api/inicio?perfil=${eu}`)).dados, { continuar: [], praVoce: [], juntos: [] });
  const id = await lista('Fila', eu);
  await api('api/lista/item', { lista: id, perfil: eu, tipo: 'movie', id: 1, dentro: true });
  let { dados } = await api(`api/inicio?perfil=${eu}`);
  assert.deepEqual(dados.praVoce.map((i) => i.id), [2, 3, 31]); // 1 já está na lista e 32 não está incluído
  assert.deepEqual(dados.praVoce[0].porque, { titulo: 'Título 1', salvou: true });
  assert.deepEqual(dados.juntos, []);
  await api('api/lista/item', { lista: id, perfil: ela, tipo: 'movie', id: 2, dentro: true });
  ({ dados } = await api(`api/inicio?perfil=${ela}`));
  assert.deepEqual(dados.juntos.map((i) => i.id), [3, 31]);
});

test('filtros: idade do Brasil em filmes vai ao TMDB e em séries é conferida uma a uma', async () => {
  const { dados } = await api('api/populares?tipo=movie&idade=10&tema=natal&generos=16,35&de=2000&ate=2010&nota=7&duracao=90&pais=BR&ordem=nota');
  const q = Object.fromEntries(pedidos.find((u) => u.pathname.includes('discover')).searchParams);
  assert.equal((await api('api/populares?tipo=movie')).dados.total, 170);
  assert.deepEqual([q.certification_country, q['certification.lte'], q.with_keywords, q.with_genres, q['primary_release_date.gte'], q['vote_average.gte'], q['with_runtime.lte'], q.with_origin_country, q.sort_by],
    ['BR', '10', '77', '16,35', '2000-01-01', '7', '90', 'BR', 'vote_average.desc']);
  assert.deepEqual(dados.itens, []); // livre no cinema e 12 no streaming: vale 12
  const series = await api('api/populares?tipo=tv&idade=12');
  assert.deepEqual(series.dados.itens.map((i) => i.id), [21]); // sem classificação não passa por livre
  assert.equal(series.dados.total, null);
  for (const ruim of ['idade=13', 'tema=constructor', 'generos=a', 'ordem=x', 'pais=ZZ', 'de=1']) assert.equal((await api(`api/populares?tipo=movie&${ruim}`)).status, 400, ruim);
});

test('sem perfil escolhido, abrir um título não anota nada', async () => {
  await api('api/buscar', { tipo: 'movie', id: 1, service: 'netflix' });
  await assert.rejects(readFile(arquivo), { code: 'ENOENT' });
  const eu = await perfil('Eu');
  await api('api/buscar', { tipo: 'movie', id: 1, service: 'netflix', perfil: eu });
  const { dados } = await api(`api/inicio?perfil=${eu}`);
  assert.deepEqual(dados.continuar.map((i) => [i.id, i.servico]), [[1, 'netflix']]);
});

test('streamings da casa: sem o que não assina, e recusa valor inválido', async () => {
  assert.deepEqual((await api('api/titulo/movie/1')).dados.reproduzir.map((s) => s.id), ['netflix']);
  assert.equal((await api('api/streamings', { streamings: ['hbo'] })).status, 200);
  const { dados } = await api('api/titulo/movie/1');
  assert.deepEqual([dados.reproduzir, dados.outros], [[], [{ nome: 'Netflix', oferta: 'subscription' }]]);
  for (const ruim of [[], ['outro'], ['hbo', 'constructor'], 'hbo']) assert.equal((await api('api/streamings', { streamings: ruim })).status, 400);
  assert.deepEqual((await api('api/pessoas')).dados.streamings, ['hbo']);
});

test('continuar assistindo: guarda onde o vídeo aberto pelo app parou', async () => {
  const eu = await perfil('Eu');
  const estado = (corpo) => new Promise((ok, erro) => {
    const req = http.request({
      host: '127.0.0.1', port: servidor.address().port, path: '/extensao/estado', method: 'POST', agent: false,
      headers: { Host: 'localhost:8765', Origin: ORIGEM_EXTENSAO, 'X-Chave-Extensao': ponte.chave },
    }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); });
    req.on('error', erro);
    req.end(JSON.stringify({ servico: 'netflix', tocando: true, tempo: 600, duracao: 3000, idade: 0, ...corpo }));
  });
  const parou = async () => (await api(`api/inicio?perfil=${eu}`)).dados.continuar.map((i) => i.progresso);
  await api('api/buscar', { tipo: 'movie', id: 1, service: 'netflix', perfil: eu });

  assert.equal(await estado({ servico: 'hbo' }), 200); // outro streaming
  await estado({ duracao: 30 }); // anúncio
  await estado({ idade: 900_000 }); // aba que já estava aberta
  assert.deepEqual(await parou(), [undefined]);
  await estado({});
  assert.deepEqual(await parou(), [{ tempo: 600, duracao: 3000 }]);
  await estado({ tocando: false, tempo: 50, duracao: 2500 }); // o streaming passou para outro vídeo
  await estado({ tempo: 610 }); // muito perto da última vez
  assert.deepEqual(await parou(), [{ tempo: 600, duracao: 3000 }]);
  await estado({ tocando: false, tempo: 2900 }); // nos créditos, sai da fileira
  assert.deepEqual(await parou(), []);
});
