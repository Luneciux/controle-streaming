import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { criarAchados } from './achados.js';
import { criarPessoas } from './pessoas.js';
import { criarServidor } from './servidor.js';
import { conferirVersao } from './versao.js';

const CHAVE = 'd'.repeat(32);
const APP = 'https://luneciux.github.io';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200), Buffer.from([0xff, 0xd9])]).toString('base64');
let pasta;
let servidor;
let vez = 0;

before(async () => {
  pasta = await mkdtemp(path.join(tmpdir(), 'offline-'));
  servidor = criarServidor({
    chave: CHAVE, abrir: async () => {}, obterIp: async () => '192.168.0.10', controle: { executar: async () => {} }, catalogo: {},
    chaves: async () => ({ TMDB_TOKEN: 'leitura', MOTN_KEY: 'segredo' }),
    pessoas: criarPessoas({ arquivo: path.join(pasta, 'pessoas.json') }), achados: criarAchados({ arquivo: path.join(pasta, 'achados.json') }),
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
});
after(async () => { servidor.close(); await rm(pasta, { recursive: true, force: true }); });

async function api(caminho, corpo, { origem = APP, chave = CHAVE } = {}) {
  const res = await fetch(`http://127.0.0.1:${servidor.address().port}/c/${chave}/${caminho}`, {
    headers: { Origin: origem, Connection: 'close' }, ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }),
  });
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'), dados: await res.json().catch(() => null) };
}
const op = (rota, corpo, em = 1000) => ({ id: (vez += 1).toString(16).padStart(16, '0'), rota, corpo, em });
const titulo = { titulo: 'O Farol', ano: '2024', poster: '/a.jpg' };

test('só a página hospedada lê as respostas, e só com a chave certa', async () => {
  assert.equal((await api('api/quem')).cors, APP);
  assert.equal((await api('api/quem', null, { origem: 'https://outro.github.io' })).cors, null);
  assert.equal((await api('', null)).cors, null);
  assert.equal((await api('api/quem', null, { chave: 'e'.repeat(32) })).status, 403);
  assert.equal((await api('api/sincronizar', { ops: [] }, { chave: 'e'.repeat(32) })).status, 403);
});

test('o que foi feito longe do notebook entra uma vez só, com os ids e as datas do celular', async () => {
  const ops = [
    op('foto', { id: 'f'.repeat(16), jpeg: JPEG }),
    op('perfil', { novo: 'aaaaaaaa', nome: 'Ana', avatar: `foto:${'f'.repeat(16)}` }),
    op('lista', { novo: 'bbbbbbbb', nome: 'No ônibus', perfil: 'aaaaaaaa' }),
    op('lista/item', { lista: 'bbbbbbbb', perfil: 'aaaaaaaa', tipo: 'movie', id: 1, dentro: true, titulo }),
    op('lista/item', { lista: 'bbbbbbbb', perfil: 'aaaaaaaa', tipo: 'tv', id: 2, dentro: true, titulo: { ...titulo, poster: 'https://mal.com/x.jpg' } }),
    op('lista/item', { lista: 'bbbbbbbb', tipo: 'movie', id: 1, passo: -1 }, Date.now() + 9e9),
  ];
  const antes = (await api('api/quem')).dados.marca;
  const { dados } = await api('api/sincronizar', { ops });
  await api('api/sincronizar', { ops }); // a resposta se perdeu e o celular mandou de novo
  const depois = (await api('api/sincronizar', { ops: [] })).dados;
  assert.deepEqual(dados.recusadas, []);
  assert.deepEqual(depois, dados);
  assert.notEqual(antes, dados.marca);
  assert.equal((await api('api/quem')).dados.marca, dados.marca);
  const [lista] = dados.casa.listas;
  assert.deepEqual([lista.id, lista.dono, lista.criadaEm], ['bbbbbbbb', 'aaaaaaaa', 1000]);
  assert.deepEqual(lista.itens.map((i) => [i.id, i.poster]), [[1, '/a.jpg'], [2, null]]);
  assert.equal(dados.casa.aplicadas, undefined);
});

test('mudança que não cabe mais é recusada com aviso, sem parar as outras', async () => {
  const ops = [
    op('lista/item', { lista: 'cccccccc', perfil: 'aaaaaaaa', tipo: 'movie', id: 3, dentro: true, titulo }),
    op('constructor', {}),
    op('lista', { id: 'bbbbbbbb', nome: 'Renomeada', perfil: 'aaaaaaaa' }),
  ];
  const { dados } = await api('api/sincronizar', { ops });
  assert.deepEqual(dados.recusadas.map((r) => r.id), [ops[0].id, ops[1].id]);
  assert.equal(dados.casa.listas[0].nome, 'Renomeada');
  for (const ops of [null, [{}], [{ id: 'x', corpo: {} }], [{ ...op('lista', {}), corpo: null }]]) assert.equal((await api('api/sincronizar', { ops })).status, 400);
});

test('o token do catálogo só vai quando pedido, e a chave da MOTN nunca', async () => {
  const sem = await api('api/sincronizar', { ops: [] });
  const com = await api('api/sincronizar', { ops: [], token: true });
  assert.equal(sem.dados.token, undefined);
  assert.equal(com.dados.token, 'leitura');
  assert.ok(!JSON.stringify(com.dados).includes('segredo'));
});

test('a página hospedada está completa e com a versão em dia', async () => {
  const { arquivos, atual, certa } = await conferirVersao();
  assert.equal(atual, certa, 'rode "npm run versao" depois de mudar a página');
  for (const arquivo of arquivos.filter((a) => a.endsWith('.js'))) {
    const texto = await readFile(new URL(arquivo, import.meta.url), 'utf8');
    for (const [, alvo] of texto.matchAll(/(?:from |import\()'([^']+)'/g)) {
      const caminho = path.posix.join(path.posix.dirname(arquivo), alvo);
      assert.ok(arquivos.includes(caminho), `${arquivo} usa ${alvo}, que não está no sw.js`);
    }
  }
});
