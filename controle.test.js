import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ACOES, criarControle, SCRIPT } from './controle.js';
import { criarServidor } from './servidor.js';

// Nenhum teste aperta teclas: ou o auxiliar é falso, ou roda no modo simulado.
function auxiliarFalso(responder) {
  const processo = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), recebido: [], morto: false });
  processo.kill = () => { processo.morto = true; };
  processo.stdin.setEncoding('utf8').on('data', (texto) => {
    for (const linha of texto.trim().split('\n')) {
      processo.recebido.push(linha);
      const [n, acao] = linha.split(' ');
      const resultado = responder(acao);
      if (resultado) processo.stdout.write(`${n} ${resultado}\r\n`);
    }
  });
  return processo;
}

test('usa um processo só e reabre se ele cair', async () => {
  const abertos = [];
  const controle = criarControle({ abrir: () => (abertos.push(auxiliarFalso(() => 'ok')), abertos.at(-1)) });
  for (const acao of ACOES) await controle.executar(acao);
  assert.equal(abertos.length, 1);
  assert.deepEqual(abertos[0].recebido, ACOES.map((a, i) => `${i + 1} ${a}`));
  abertos[0].emit('exit', 1);
  await controle.executar('mute');
  assert.equal(abertos.length, 2);
  controle.encerrar();
  assert.equal(abertos[1].morto, true);
});

test('auxiliar mudo: dá erro no prazo e é derrubado, para a tecla não sair atrasada', async () => {
  const mudo = auxiliarFalso(() => null);
  const controle = criarControle({ abrir: () => mudo, prazo: 30 });
  await assert.rejects(controle.executar('playpause'), { status: 500 });
  assert.equal(mudo.morto, true);
});

test('rota api/control: lista fixa, chave obrigatória e aviso de foco', async (t) => {
  const auxiliar = auxiliarFalso((acao) => ({ fullscreen: 'foco', closetab: 'titulo' })[acao] ?? 'ok');
  const chave = 'f'.repeat(32);
  const servidor = criarServidor({ chave, controle: criarControle({ abrir: () => auxiliar }) });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  t.after(() => servidor.close());
  const pedir = async (corpo, k = chave, method = 'POST') => {
    const res = await fetch(`http://127.0.0.1:${servidor.address().port}/c/${k}/api/control`, {
      method, body: method === 'POST' ? JSON.stringify(corpo) : undefined, headers: { Connection: 'close' },
    });
    return { status: res.status, dados: await res.json() };
  };
  assert.equal((await pedir({ action: 'playpause' })).status, 200);
  const foco = await pedir({ action: 'fullscreen' });
  assert.equal(foco.status, 409);
  assert.match(foco.dados.erro, /Chrome/);
  for (const action of ['playaberto', 'enter', 'mute\n9 volup', 'PLAYPAUSE', '', null, ['mute'], { a: 1 }, 'constructor']) {
    assert.equal((await pedir({ action })).status, 400, JSON.stringify(action));
  }
  assert.equal((await pedir({ action: 'closetab' })).status, 409);
  assert.equal((await pedir({ key: 'a' })).status, 400);
  assert.equal((await pedir({ action: 'mute' }, 'a'.repeat(32))).status, 403);
  assert.equal((await pedir(null, chave, 'GET')).status, 404);
  assert.deepEqual(auxiliar.recebido.map((l) => l.split(' ')[1]), ['playpause', 'fullscreen', 'closetab']);
});

test('auxiliar de verdade no modo simulado, sem apertar nada', { skip: process.platform !== 'win32' }, async () => {
  const controle = criarControle({ simular: true, prazo: 30_000 });
  try {
    // 40 é o tamanho que o Windows de 64 bits exige em SendInput. Sem o Chrome na frente, só o play passa.
    const esperado = {
      playpause: /^simulado-40-(espaco|midia)$/, volup: /^simulado-40-cima$/, voldown: /^simulado-40-baixo$/, mute: /^simulado-40-m$/,
      back: /^simulado-40-esquerda$/, forward: /^simulado-40-direita$/, fullscreen: /^simulado-40-(f|esc)$/, closetab: /^simulado-40-fechar$/,
    };
    for (const acao of ACOES) {
      const resultado = await controle.executar(acao).catch((erro) => erro.status);
      if (resultado === 409 && acao !== 'playpause') continue;
      assert.match(String(resultado), esperado[acao], acao);
    }
  } finally {
    controle.encerrar();
  }
});

test('só reconhece aba de streaming pelo título', { skip: process.platform !== 'win32' }, async () => {
  const sim = ['Netflix - Google Chrome', 'Prime Video: Fallout - Temporada 1 - Google Chrome', 'The Last of Us • HBO Max - Google Chrome',
    'HBO Max', 'Andor | Disney+ - Google Chrome', 'Dark - Netflix'];
  const nao = ['Controle Streaming - Google Chrome', 'netflix - Pesquisa Google - Google Chrome', 'Netflix - sua fatura - Gmail - Google Chrome',
    'Prime Video: novidades - Gmail - Google Chrome', 'Trailer | Netflix - YouTube - Google Chrome', 'Meu documento', 'Lista da Netflix.docx', ''];
  const classe = SCRIPT.slice(0, SCRIPT.indexOf('$simular'));
  const comando = `${classe}
$OutputEncoding = [Console]::OutputEncoding = [Text.Encoding]::UTF8
([Environment]::GetEnvironmentVariable('TITULOS') -split "\`n" | ForEach-Object { [Teclas]::TituloDeStreaming($_) }) -join ','`;
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', comando],
    { env: { ...process.env, TITULOS: [...sim, ...nao].join('\n') }, windowsHide: true });
  assert.deepEqual(stdout.trim().split(','), [...sim.map(() => 'True'), ...nao.map(() => 'False')]);
});
