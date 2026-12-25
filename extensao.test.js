import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import './extensao/regras.js';
import { criarAchados, montarLink, paginaSemPlay } from './achados.js';
import { criarPonte, ORIGEM_EXTENSAO } from './ponte.js';
import { criarServidor } from './servidor.js';

test('extensão: reconhece só os botões de pular liberados pelo site', () => {
  for (const t of ['Pular abertura', 'PULAR INTRODUÇÃO', 'Pular recapitulação', 'Pular resumo', 'Skip Intro', 'Skip Recap',
    'Pular', ' Pular anúncio ', 'Pular anúncios', 'Skip Ad', 'Skip', 'Pular trailer']) assert.equal(ehDePular(t), true, t);
  for (const t of ['Pular para o conteúdo', 'Skip to main content', 'Pular 10 segundos', 'Pular em 5', 'Anúncio 1 de 2', 'Pular créditos',
    'Próximo episódio', 'Assinar sem anúncios', 'Alugar', '', null]) assert.equal(ehDePular(t), false, String(t));
});

test('extensão: permissões mínimas e origem fixa igual à do servidor', async () => {
  const m = JSON.parse(await readFile(new URL('./extensao/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.permissions, ['storage']);
  assert.deepEqual(m.host_permissions, ['http://localhost:8765/*']);
  for (const site of m.content_scripts[0].matches) assert.match(site, /^https:\/\/\*\.(netflix|primevideo|hbomax|disneyplus)\.com\/\*$/);
  for (const js of [...m.content_scripts[0].js, m.background.service_worker]) await readFile(new URL(`./extensao/${js}`, import.meta.url));
  const id = createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  assert.equal(ORIGEM_EXTENSAO, `chrome-extension://${id}`);
});

const CELULAR = 'a'.repeat(32);
let pasta;
let servidor;
let ponte;
let relogio;
let teclas;
let abertos;
let diagnostico;

before(async () => { pasta = await mkdtemp(path.join(tmpdir(), 'ponte-')); });
after(async () => { servidor.close(); await rm(pasta, { recursive: true, force: true }); });
beforeEach(async () => {
  relogio = 1_000_000;
  teclas = [];
  abertos = [];
  const controle = { executar: async (a) => { teclas.push(a); } };
  const dir = await mkdtemp(path.join(pasta, 't-'));
  diagnostico = path.join(dir, 'diagnostico-busca.json');
  const achados = criarAchados({ arquivo: path.join(dir, 'achados.json') });
  ponte = criarPonte({ controle, achados, agora: () => relogio, arquivo: path.join(dir, 'opcoes.json') });
  const proibido = async () => { throw new Error('gastaria consulta'); };
  const disponibilidade = { salvo: async () => null, obter: proibido, atualizar: proibido, uso: async () => 0 };
  const catalogo = { titulo: async () => ({ titulo: 'A Estrela de Belém', original: 'The Star', ano: '2017' }) };
  servidor?.close();
  servidor = criarServidor({ chave: CELULAR, abrir: async (l) => { abertos.push(l); }, controle, ponte, achados, catalogo, disponibilidade });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
});

function pedir(caminho, corpo, headers = {}) {
  return new Promise((ok, falha) => {
    const req = http.request({
      host: '127.0.0.1', port: servidor.address().port, path: caminho, method: corpo ? 'POST' : 'GET', agent: false,
      headers: { Host: 'localhost:8765', Origin: ORIGEM_EXTENSAO, 'X-Chave-Extensao': ponte.chave, ...headers },
    }, async (res) => {
      let texto = '';
      for await (const parte of res) texto += parte;
      ok({ status: res.statusCode, dados: JSON.parse(texto) });
    });
    req.on('error', falha);
    req.end(corpo && JSON.stringify(corpo));
  });
}
const estado = (extra) => pedir('/extensao/estado', { servico: 'hbo', tocando: false, tempo: 5, duracao: 100, idade: 1000, ...extra });
const abrirHbo = () => pedir(`/c/${CELULAR}/api/open`, { url: 'https://play.hbomax.com/video/watch/1' });
const player = async () => (await pedir(`/c/${CELULAR}/api/player`)).dados;

test('ponte: só a extensão deste notebook entra, e as chaves não se misturam', async () => {
  assert.equal((await player()).extensao, false);
  assert.equal((await pedir('/extensao/parear', {})).dados.chave, ponte.chave);
  assert.equal((await player()).extensao, true);
  assert.equal((await player()).extensaoAntiga, true);
  const { version } = JSON.parse(await readFile(new URL('./extensao/manifest.json', import.meta.url), 'utf8'));
  await pedir('/extensao/parear', { versao: version });
  assert.equal((await player()).extensaoAntiga, false);
  for (const headers of [{ Origin: 'https://www.netflix.com' }, { Origin: 'chrome-extension://outra' }, { Host: '192.168.0.10:8765' }]) {
    assert.equal((await pedir('/extensao/parear', {}, headers)).status, 403);
  }
  assert.equal((await pedir('/extensao/estado', {}, { 'X-Chave-Extensao': CELULAR })).status, 403);
  assert.equal((await pedir(`/c/${ponte.chave}/api/player`)).status, 403);
  assert.equal((await pedir('/extensao/open', { url: 'https://www.netflix.com' })).status, 404);
  assert.equal((await pedir('/extensao/parear')).status, 405);
});

test('ponte: o celular vê o estado, que vence em 6 segundos', async () => {
  assert.equal((await player()).estado, null);
  await estado({ tocando: true });
  assert.deepEqual((await player()).estado, { tocando: true, tempo: 5, duracao: 100 });
  relogio += 6000;
  assert.equal((await player()).estado, null);
  for (const ruim of [{ servico: 'x' }, { tocando: 1 }, { tempo: -1 }, { tempo: '5' }, { duracao: 1e9 }]) {
    assert.equal((await estado(ruim)).status, 400, JSON.stringify(ruim));
  }
});

test('ponte: play só no vídeo que o app abriu, pausado, e uma vez', async () => {
  const play = () => pedir('/extensao/play', { servico: 'hbo' });
  assert.equal((await estado()).dados.play, false);
  assert.equal((await play()).status, 409);
  await abrirHbo();
  relogio += 5000;
  assert.equal((await estado({ idade: 60_000 })).dados.play, false); // aba que já estava aberta
  assert.equal((await estado({ servico: 'netflix' })).dados.play, false);
  assert.equal((await estado()).dados.play, true);
  assert.equal((await play()).status, 200);
  assert.equal((await play()).status, 409);
  assert.deepEqual(teclas, ['playaberto']);

  await abrirHbo();
  relogio += 5000;
  await estado({ tocando: true }); // começou sozinho
  assert.equal((await estado()).dados.play, false); // pausado depois, pela pessoa
  await abrirHbo();
  relogio += 91_000;
  assert.equal((await estado()).dados.play, false);
  assert.equal((await play()).status, 409);
  assert.deepEqual(teclas, ['playaberto']);
});

test('ponte: liga e desliga do celular chega à extensão e fica salvo', async () => {
  assert.equal((await estado()).dados.pular, true);
  await pedir(`/c/${CELULAR}/api/pular`, { ligado: false });
  assert.equal((await estado()).dados.pular, false);
  assert.equal((await player()).pular, false);
  assert.equal((await pedir(`/c/${CELULAR}/api/pular`, { ligado: 'sim' })).status, 400);
});

/* ---------- Procurar no streaming ---------- */

const ESTRELA = { nomes: ['A Estrela de Belém', 'The Star'], ano: 2017, tipo: 'movie' };
const item = (id, rotulos, tipo = null) => ({ id, forma: null, tipo, rotulos });

test('busca: só escolhe quando há um único resultado com o nome igual', () => {
  const escolher = (lista, pedido = ESTRELA) => { const r = escolherResultado(lista, pedido); return r.resultado?.id ?? r.motivo; };
  assert.equal(escolher([item('a', ['A ESTRELA DE BELEM']), item('b', ['A Estrela de Belém 2']), item('c', ['Star'])]), 'a');
  assert.equal(escolher([item('a', ['The Star, Filme']), item('b', ['The Star, Série'])]), 'a');
  assert.equal(escolher([item('a', ['The Star (1968)']), item('b', ['The Star (2017)'])]), 'b');
  assert.equal(escolher([item('a', ['The Star (1968)'])]), 'nenhum');
  assert.equal(escolher([item('a', ['The Star']), item('a', ['A Estrela de Belém'])]), 'a'); // mesmo título duas vezes
  assert.equal(escolher([item('a', ['The Star']), item('b', ['The Star'])]), 'varios');
  assert.equal(escolher([item('a', ['The Star'], 'tv')]), 'nenhum');
  assert.equal(escolher([item('a', ['Alugar The Star']), item('b', ['The Star: bastidores'])]), 'nenhum');
  assert.equal(escolher([item('a', ['Blade Runner 2049'])], { nomes: ['Blade Runner'], ano: 1982, tipo: 'movie' }), 'nenhum');
  assert.equal(escolher([item('a', ['1917'])], { nomes: ['1917'], ano: 2019, tipo: 'movie' }), 'a');
  assert.equal(escolher([item('a', ['The Truman Show'])], { nomes: ['The Truman'], ano: null, tipo: 'movie' }), 'nenhum');
  assert.equal(escolher([item('a', ['千と千尋の神隠し'])], { nomes: ['千と千尋の神隠し'], ano: 2001, tipo: 'movie' }), 'a');
});

test('busca: lê os botões da página de um filme já começado na HBO', () => {
  const ler = (t) => ehDeAssistir(t, ESTRELA.nomes);
  assert.equal(ler('\u2066\u2068Retomar A Estrela de Belém, 1 hora 25 minutos para terminar\u2069\u2069'), 'retomar');
  assert.equal(ler('Retomar A Estrela de Belém, 25 minutos para terminar'), 'retomar');
  for (const t of ['Retomar A Estrela de Belém, 25 min restantes', 'Continuar · 1h 25min restantes', 'Retomar 1h25min para terminar', 'Continuar assistindo, faltam 25 minutos',
    'Resume The Star, 1 hour 25 minutes left', 'Resume 25m remaining', 'Resume The Star, 25 minutes to finish']) assert.equal(ler(t), 'retomar', t);
  for (const t of ['\u2066\u2068Reiniciar A Estrela de Belém\u2069\u2069', 'Reiniciar', '\u2066\u2068Assistir trailer de A Estrela de Belém\u2069\u2069', 'Trailer',
    'Continuar para terminar', 'Continuar para terminar a compra', 'Continuar aluguel, 25 horas restantes', 'Alugar, 48 horas para terminar', 'Continuar assinatura', 'Resume trailer, 1 min left', 'Retomar Outro Filme, 25 minutos para terminar']) assert.equal(ler(t), null, t);
});

test('link que abre a página do filme, e não o vídeo, pede o play', () => {
  const id = '387ff19b-87e5-44c8-bf97-f67e5f614a8c';
  assert.equal(paginaSemPlay('hbo', `https://play.hbomax.com/movie/${id}`), id);
  assert.equal(paginaSemPlay('disney', `https://www.disneyplus.com/browse/entity-${id}`), id);
  assert.equal(paginaSemPlay('hbo', `https://play.hbomax.com/video/watch/${id}`), null);
  assert.equal(paginaSemPlay('netflix', 'https://www.netflix.com/watch/81234567'), null);
});

test('busca: nunca confunde compra, trailer ou perfil com assistir', () => {
  for (const t of ['Iniciar', 'Assistir', 'Assistir agora', 'Reproduzir', 'Play', 'Watch Now', 'Assistir A Estrela de Belém', 'Play S1 E1', 'Assistir T1:E3']) {
    assert.equal(ehDeAssistir(t, ESTRELA.nomes), 'assistir', t);
  }
  for (const t of ['Retome', 'Retomar', 'Continuar', 'Continuar assistindo', 'Continue Watching', 'Resume', 'Retome\n1 h 25 min restantes', 'Retomar T2 Ep. 4', 'Resume The Star']) {
    assert.equal(ehDeAssistir(t, ESTRELA.nomes), 'retomar', t);
  }
  for (const t of ['Assistir trailer', 'Alugar', 'Comprar', 'Assinar', 'Assine para assistir', 'Assista com HBO Max', 'Play trailer', 'Assistir do início',
    'Começar do início', 'Minha lista', 'Baixar', 'Continuar para o pagamento', 'Assistir Outro Filme', '']) assert.equal(ehDeAssistir(t, ESTRELA.nomes), null, t);
  const b = (tipo, texto, topo) => ({ tipo, texto, topo });
  assert.equal(escolherBotao([b('assistir', 'Iniciar', 300), b('retomar', 'Retome', 300)]).texto, 'Retome');
  assert.equal(escolherBotao([b('assistir', 'Play', 700), b('assistir', 'Assistir', 300)]).texto, 'Assistir');
  assert.equal(escolherBotao([b('assistir', 'Play', 300), b('assistir', 'Assistir', 310)]), null);
  assert.equal(escolherBotao([]), null);
  for (const t of ['Quem está assistindo?', "Who's watching?", 'Escolha seu perfil']) assert.equal(pedePerfil(t), true, t);
  assert.equal(pedePerfil('Continue assistindo'), false);
});

const ID = '387ff19b-87e5-44c8-bf97-f67e5f614a8c';
test('busca: o servidor monta o link oficial só com o código do título', () => {
  assert.deepEqual(montarLink('hbo', `https://play.hbomax.com/movie/${ID}?x=https://mal.com`, 'movie'), { link: `https://play.hbomax.com/movie/${ID}`, alvo: ID });
  assert.equal(montarLink('hbo', `https://www.hbomax.com/movie/${ID}`, 'movie').alvo, ID); // endereço real de quem entrou na conta
  assert.equal(montarLink('disney', `https://www.disneyplus.com/pt-br/browse/entity-${ID}`, 'tv').alvo, null);
  assert.equal(montarLink('netflix', 'https://www.netflix.com/watch/80057281?trackId=1', 'tv').link, 'https://www.netflix.com/title/80057281');
  assert.equal(montarLink('prime', 'https://www.primevideo.com/region/na/detail/0HAQAA7JM43QWX0H6GUD3IOF70/ref=x', 'movie').link,
    'https://www.primevideo.com/detail/0HAQAA7JM43QWX0H6GUD3IOF70?autoplay=1');
  for (const [s, href, tipo] of [['hbo', `https://hbomax.com.mal.com/movie/${ID}`, 'movie'], ['hbo', `https://play.hbomax.com/movie/${ID}`, 'tv'],
    ['hbo', 'https://play.hbomax.com/settings', 'movie'], ['netflix', `https://play.hbomax.com/movie/${ID}`, 'movie'], ['hbo', 'javascript:1', 'movie'], ['hbo', 5, 'movie']]) {
    assert.throws(() => montarLink(s, href, tipo), { status: 400 }, String(href));
  }
});

test('busca: uma aba, uma vez, link salvo sem gastar consulta e apagado em "Não era este"', async () => {
  const celular = (rota, corpo) => pedir(`/c/${CELULAR}/api/${rota}`, corpo);
  const falar = (evento, extra) => pedir('/extensao/busca', { servico: 'hbo', evento, idade: 1000, aba: 7, ...extra });
  const alvo = { tipo: 'movie', id: 355547, service: 'hbo' };
  assert.equal((await falar('chegou')).dados, null); // ninguém pediu
  await celular('buscar', alvo);
  assert.deepEqual(abertos, ['https://play.hbomax.com/']);
  relogio += 2000;
  assert.equal((await falar('chegou', { idade: 60_000 })).dados, null); // aba antiga
  assert.deepEqual((await falar('chegou')).dados, { etapa: 'procurar', ...ESTRELA, digitar: true });
  assert.equal((await falar('chegou', { aba: 8 })).dados, null);
  assert.equal((await falar('achou', { aba: 8, href: `https://play.hbomax.com/movie/${ID}` })).dados, null);
  assert.equal((await falar('achou', { href: 'https://mal.com' })).status, 400);
  assert.equal((await falar('achou', { href: `https://play.hbomax.com/movie/${ID}` })).dados.abrir, `https://play.hbomax.com/movie/${ID}`);
  assert.deepEqual((await falar('chegou', { idade: 100 })).dados, { etapa: 'play', alvo: ID, nomes: ESTRELA.nomes });
  await falar('tocou');
  assert.equal((await falar('chegou')).dados, null);
  assert.deepEqual((await player()).busca, { tipo: 'movie', id: 355547, servico: 'hbo', situacao: 'abriu', motivo: null, passo: 'tocou', achado: true });

  assert.equal((await celular('open', alvo)).status, 200); // consultas é proibido neste teste
  assert.equal(abertos.at(-1), `https://play.hbomax.com/movie/${ID}`);
  assert.deepEqual((await falar('chegou', { idade: 100 })).dados, { etapa: 'play', alvo: ID, nomes: ESTRELA.nomes });
  assert.equal((await celular('onde/movie/355547')).dados.achados[0].id, 'hbo');
  await celular('esquecer', alvo);
  assert.deepEqual((await celular('onde/movie/355547')).dados.achados, []);

  await celular('buscar', alvo);
  // A HBO manda para a entrada ou pede o perfil: espera a pessoa e continua, na mesma aba.
  await falar('chegou', { idade: 100, onde: 'www.hbomax.com/' });
  await falar('login', { motivo: 'entrada', sinal: 'dominio', onde: 'www.hbomax.com/' });
  relogio += 110_000;
  assert.equal((await player()).busca.situacao, 'login');
  assert.equal((await falar('chegou')).dados.etapa, 'procurar');
  await falar('login', { motivo: 'perfil' });
  assert.equal((await player()).busca.motivo, 'perfil');
  await falar('voltou');
  assert.equal((await player()).busca.situacao, 'procurando');
  await falar('digitou', { onde: 'play.hbomax.com/search' });
  await falar('sem-campo', { onde: 'play.hbomax.com/', detalhe: 'x'.repeat(5000) });
  assert.equal((await player()).busca.situacao, 'sem-campo');
  assert.equal((await player()).busca.passo, 'sem-campo, play.hbomax.com/');
  const { passos } = JSON.parse(await readFile(diagnostico, 'utf8'));
  assert.deepEqual(passos.map((p) => p.evento), ['chegou', 'login', 'chegou', 'login', 'voltou', 'digitou', 'sem-campo']);
  assert.equal(passos[1].sinal, 'dominio');
  assert.equal(passos.at(-1).detalhe.length, 4000);
  assert.equal((await falar('achou', { href: `https://play.hbomax.com/movie/${ID}` })).dados, null); // já terminou
  await celular('buscar', alvo);
  relogio += 15_000;
  assert.equal((await player()).busca.situacao, 'sem-resposta');
  assert.equal((await falar('qualquer')).dados, null);
  assert.deepEqual(teclas, []);
});
