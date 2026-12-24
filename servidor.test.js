import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { validarLink } from './comum.js';
import { criarServidor, SERVICOS } from './servidor.js';

const CHAVE = 'a'.repeat(32);
const abertos = [];
const servidor = criarServidor({
  chave: CHAVE,
  abrir: async (link) => { abertos.push(link); },
  obterIp: async () => '192.168.0.10',
});

before(() => new Promise((ok) => servidor.listen(0, '127.0.0.1', ok)));
after(() => new Promise((ok) => servidor.close(ok)));
beforeEach(() => { abertos.length = 0; });

function pedir(caminho, { metodo = 'GET', host = 'localhost:8765', corpo } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: servidor.address().port, path: caminho, method: metodo, headers: { Host: host }, agent: false,
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (parte) => { texto += parte; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, texto }));
    });
    req.on('error', reject);
    req.end(corpo);
  });
}

const abrir = (dados, chave = CHAVE) =>
  pedir(`/c/${chave}/api/open`, { metodo: 'POST', corpo: JSON.stringify(dados) });

test('aceita links dos quatro streamings e subdomínios', () => {
  for (const { url } of SERVICOS) assert.equal(validarLink(url), url);
  assert.equal(validarLink('https://netflix.com/title/1'), 'https://netflix.com/title/1');
});

test('recusa links fora da lista', async () => {
  const ruins = [
    'http://www.netflix.com/watch/1',
    'https://fakenetflix.com/watch/1',
    'https://www.netflix.com.exemplo.com/watch/1',
    'https://exemplo.com/www.netflix.com',
    'https://www.netflix.com@exemplo.com/',
    'https://usuario:senha@www.netflix.com/',
    'https://www.netflix.com:8443/',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'nada',
  ];
  for (const url of ruins) {
    const res = await abrir({ url });
    assert.equal(res.status, 400, url);
    assert.ok(JSON.parse(res.texto).erro);
  }
  assert.deepEqual(abertos, []);
});

test('chave errada recebe 403 e não abre nada', async () => {
  const errada = 'b'.repeat(32);
  assert.equal((await pedir(`/c/${errada}/`)).status, 403);
  assert.equal((await pedir(`/c/${errada}/api/services`)).status, 403);
  assert.equal((await abrir({ service: 'netflix' }, errada)).status, 403);
  assert.deepEqual(abertos, []);
});

test('página inicial exige Host localhost:8765', async () => {
  const errado = await pedir('/', { host: 'exemplo.com:8765' });
  assert.equal(errado.status, 403);
  assert.ok(!errado.texto.includes(CHAVE));

  const certo = await pedir('/');
  assert.equal(certo.status, 200);
  assert.ok(certo.texto.includes(`http://192.168.0.10:8765/c/${CHAVE}/`));
  assert.equal(certo.headers['cache-control'], 'no-store');
  assert.equal(certo.headers['referrer-policy'], 'no-referrer');
  assert.equal(certo.headers['x-frame-options'], 'DENY');
});

test('cada serviço abre exatamente o link esperado', async () => {
  for (const { id, url } of SERVICOS) {
    abertos.length = 0;
    assert.equal((await abrir({ service: id })).status, 200);
    assert.deepEqual(abertos, [url]);
  }
});

test('recusa serviço desconhecido, JSON inválido e corpo acima de 8 KB', async () => {
  assert.equal((await abrir({ service: 'outro' })).status, 400);
  assert.equal((await pedir(`/c/${CHAVE}/api/open`, { metodo: 'POST', corpo: '{' })).status, 400);
  assert.equal((await abrir({ url: 'x'.repeat(9000) })).status, 413);
  assert.deepEqual(abertos, []);
});

test('tela do celular e lista de serviços respondem com a chave certa', async () => {
  assert.equal((await pedir(`/c/${CHAVE}/`)).status, 200);
  const lista = JSON.parse((await pedir(`/c/${CHAVE}/api/services`)).texto);
  assert.deepEqual(lista, SERVICOS.map(({ id, nome, titulo }) => ({ id, nome, titulo })));
});
