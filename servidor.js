import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import dgram from 'node:dgram';
import { readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { hostname } from 'node:os';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { criarAchados, linkDoFilme, paginaSemPlay } from './achados.js';
import { alvoDoItem, MUDANCAS } from './casa.js';
import { criarCatalogo } from './catalogo.js';
import { lerChaves } from './chaves.js';
import { ErroHttp, linkDeBusca, numero, STREAMINGS, streamingValido, tipoValido, validarLink } from './comum.js';
import { criarConsultas } from './consultas.js';
import { ACOES, criarControle } from './controle.js';
import { criarDisponibilidade, linksPara, PLANO_MENSAL } from './disponibilidade.js';
import { criarPessoas } from './pessoas.js';
import { criarPonte, ORIGEM_EXTENSAO } from './ponte.js';

const PORTA = 8765;
const LIMITE_CORPO = 8 * 1024;
const VIDEO_CURTO = 5 * 60; // trailer ou anúncio, e não o título
const RITMO_PROGRESSO = 20_000;
const LIMITE_SINCRONIA = 1024 * 1024;
// A página hospedada do modo offline. Só ela, além da página do próprio notebook, pode ler as respostas.
const ORIGEM_APP = 'https://luneciux.github.io';
const LIMITE_FOTO = 220 * 1024; // a foto vai em base64
const ARQUIVO_CHAVE = new URL('./chave.txt', import.meta.url);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://image.tmdb.org; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'";
const ARQUIVOS = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  ...Object.fromEntries(['base', 'conexao', 'player', 'perfis', 'listas', 'titulo', 'catalogo'].map((m) => [`/celular/${m}.js`, [`celular/${m}.js`, 'text/javascript']])),
  '/fontes/texto.woff2': ['fontes/texto.woff2', 'font/woff2'],
  '/manifesto.webmanifest': ['manifesto.webmanifest', 'application/manifest+json'],
  '/icones/192.png': ['icones/192.png', 'image/png'],
  '/estilo.css': ['estilo.css', 'text/css'],
  '/teste': ['teste.html', 'text/html'],
};

/** Títulos fixos da página de teste de reprodução. */
export const SERVICOS = [
  { id: 'netflix', nome: 'Netflix', titulo: 'Stranger Things', url: 'https://www.netflix.com/watch/80057281' },
  { id: 'prime', nome: 'Prime Video', titulo: 'Fallout', url: 'https://www.primevideo.com/detail/0HAQAA7JM43QWX0H6GUD3IOF70?autoplay=1' },
  { id: 'hbo', nome: 'HBO Max', titulo: 'The Last of Us', url: 'https://play.hbomax.com/show/93ba22b1-833e-47ba-ae94-8ee7b9eefa9a' },
  { id: 'crunchyroll', nome: 'Crunchyroll', titulo: 'Jujutsu Kaisen, episódio 1', url: 'https://www.crunchyroll.com/watch/G69XGG44R/ryomen-sukuna' },
];

/** Abre no navegador padrão, sem passar por shell. */
export function abrirNoNavegador(url) {
  const [programa, args] = process.platform === 'win32'
    ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  return new Promise((resolve, reject) => {
    const filho = spawn(programa, args, { shell: false, stdio: 'ignore', detached: true });
    filho.once('error', reject);
    filho.once('spawn', () => {
      filho.unref();
      resolve();
    });
  });
}

/** IP da placa usada para sair à rede. O connect em UDP só escolhe a rota, não envia nada. */
export function ipDaRede() {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', (erro) => {
      socket.close();
      reject(erro);
    });
    socket.connect(53, '8.8.8.8', () => {
      const { address } = socket.address();
      socket.close();
      resolve(address);
    });
  });
}

async function carregarChave() {
  try {
    const chave = (await readFile(ARQUIVO_CHAVE, 'utf8')).trim();
    if (/^[0-9a-f]{32}$/.test(chave)) return chave;
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw erro;
  }
  const nova = randomBytes(16).toString('hex');
  await writeFile(ARQUIVO_CHAVE, nova, { mode: 0o600 });
  return nova;
}

function chaveConfere(recebida, esperada) {
  const resumo = (valor) => createHash('sha256').update(valor).digest();
  return timingSafeEqual(resumo(recebida), resumo(esperada));
}

function ehDoProprioNotebook(req) {
  const ip = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  return ip === '::1' || ip.startsWith('127.');
}

async function lerJson(req, limite = LIMITE_CORPO) {
  const partes = [];
  let tamanho = 0;
  for await (const parte of req) {
    tamanho += parte.length;
    // Continua lendo sem guardar, para o celular conseguir receber a resposta.
    if (tamanho <= limite) partes.push(parte);
    else if (tamanho > Math.max(limite * 2, 1024 * 1024)) req.destroy();
  }
  if (tamanho > limite) throw new ErroHttp(413, 'Pedido grande demais.');
  let dados;
  try {
    dados = JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroHttp(400, 'Pedido inválido.');
  }
  if (!dados || typeof dados !== 'object') throw new ErroHttp(400, 'Pedido inválido.');
  return dados;
}

async function paginaInicial(chave, obterIp) {
  let ip;
  try {
    ip = await obterIp();
  } catch {
    throw new ErroHttp(503, 'O notebook está sem rede. Conecte ao Wi-Fi e atualize a página.');
  }
  const endereco = `http://${ip}:${PORTA}/c/${chave}/`;
  const qr = await QRCode.toString(endereco, { type: 'svg', margin: 2 });
  return `<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Controle Streaming</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center;
    justify-content: center; gap: 1.2rem; background: #111318; color: #f2f3f5;
    font: 1.2rem system-ui, sans-serif; text-align: center; }
  h1, p { margin: 0; padding: 0 1rem; }
  .qr svg { display: block; width: min(65vh, 90vw); height: auto; border-radius: 12px; }
  code { overflow-wrap: anywhere; color: #b9c0cc; }
</style>
<h1>Aponte a câmera do celular</h1>
<div class="qr">${qr}</div>
<p><code>${endereco}</code></p>
<p>O celular precisa estar no mesmo Wi-Fi do notebook.</p>
</html>`;
}

export function criarServidor({ chave, abrir = abrirNoNavegador, obterIp = ipDaRede, pessoas = criarPessoas(), chaves = lerChaves, catalogo = criarCatalogo({ assinados: pessoas.assinados, chaves }), disponibilidade = criarDisponibilidade(), controle = criarControle(), achados = criarAchados(), ponte = criarPonte({ controle, achados }) }) {
  const consultar = criarConsultas({ catalogo, pessoas });

  /** O celular nunca manda o link do catálogo: só diz o título, e o link sai do que está salvo aqui. */
  /** O link abre a página do filme, e não o vídeo: a extensão aperta o botão de assistir. */
  async function playNaPagina(tipo, id, servico, alvo) {
    const { titulo, original } = await catalogo.titulo({ tipo, id }).catch(() => ({})); // só ajuda a ler o botão
    return { tipo, id, servico, alvo, nomes: [titulo, original].filter(Boolean) };
  }

  async function escolherLink(pedido) {
    if (pedido.tipo !== undefined) {
      const tipo = tipoValido(pedido.tipo);
      const id = numero(pedido.id, 'id');
      const servico = streamingValido(pedido.service);
      const ehEpisodio = tipo === 'tv' && pedido.temporada !== undefined;
      const temporada = ehEpisodio ? numero(pedido.temporada, 'temporada', { min: 0, max: 999 }) : undefined;
      const episodio = ehEpisodio ? numero(pedido.episodio, 'episódio', { max: 9999 }) : undefined;
      let alvo;
      if (ehEpisodio) { // confere o episódio antes de gastar consulta
        const encontrado = (await catalogo.episodios({ id, temporada })).find((e) => e.numero === episodio);
        if (!encontrado) throw new ErroHttp(404, 'Episódio não encontrado.');
        alvo = { temporada, ...encontrado };
      }
      // Link achado pela busca: vale sem gastar consulta. Em episódio, é a página da série.
      const achado = (await achados.de(tipo, id))[servico];
      if (achado) {
        const salvo = alvo && await disponibilidade.salvo(tipo, id);
        const direto = salvo && linksPara(salvo.dados, alvo)[servico];
        if (direto) return { link: validarLink(direto.link), proprio: direto.proprio };
        if (!achado.alvo) return { link: validarLink(achado.link), proprio: !alvo };
        return { link: validarLink(achado.link), proprio: true, play: await playNaPagina(tipo, id, servico, achado.alvo) };
      }
      const escolhido = linksPara(await disponibilidade.obter(tipo, id), alvo)[servico];
      if (!escolhido) throw new ErroHttp(404, `Não achei o link direto deste título para ${STREAMINGS[servico]}. Nada foi aberto.`);
      const link = validarLink(tipo === 'movie' ? linkDoFilme(servico, escolhido.link) : escolhido.link);
      const alvoDoPlay = tipo === 'movie' && paginaSemPlay(servico, link);
      return { link, proprio: escolhido.proprio, ...(alvoDoPlay && { play: await playNaPagina(tipo, id, servico, alvoDoPlay) }) };
    }
    if (pedido.service !== undefined) {
      const servico = SERVICOS.find((s) => s.id === pedido.service);
      if (!servico) throw new ErroHttp(400, 'Streaming desconhecido.');
      return { link: validarLink(servico.url), proprio: true };
    }
    if (typeof pedido.url !== 'string') throw new ErroHttp(400, 'Faltou o link.');
    return { link: validarLink(pedido.url), proprio: true };
  }

  async function consultarCatalogo(caminho, busca) {
    const comum = await consultar(caminho, busca);
    if (comum) return comum;

    if (caminho === 'uso') return { consultas: await disponibilidade.uso(), plano: PLANO_MENSAL };

    const [recurso, a, b, ...resto] = caminho.split('/');
    if (resto.length || b === undefined) return null;
    if (recurso === 'onde') { // só o que já está salvo: abrir a página do título não gasta consulta
      const [salvo, porBusca] = await Promise.all([disponibilidade.salvo(tipoValido(a), numero(b, 'id')), achados.de(a, numero(b, 'id'))]);
      const daCasa = await pessoas.assinados();
      const links = salvo ? linksPara(salvo.dados) : {};
      const achadosNaBusca = Object.keys(porBusca).map((id) => ({ id, nome: STREAMINGS[id], achado: true }));
      if (!salvo) return { salvo: false, achados: achadosNaBusca };
      return {
        salvo: true,
        achados: achadosNaBusca,
        podeAtualizar: a === 'movie' && salvo.podeAtualizar,
        reproduzir: Object.keys(links).filter((id) => daCasa.includes(id)).map((id) => ({ id, nome: STREAMINGS[id] })),
        outros: salvo.dados.opcoes.filter((o) => !o.link || !daCasa.includes(o.servico)).map(({ nome, oferta, canal }) => ({ nome, oferta, canal })),
      };
    }
    if (recurso === 'temporada') {
      const id = numero(a, 'id');
      const temporada = numero(b, 'temporada', { min: 0, max: 999 });
      const [episodios, salvo, porBusca] = await Promise.all([catalogo.episodios({ id, temporada }), disponibilidade.salvo('tv', id), achados.de('tv', id)]);
      const daCasa = await pessoas.assinados();
      return episodios.map((e) => ({
        numero: e.numero,
        nome: e.nome,
        imagem: e.imagem,
        duracao: e.duracao,
        // null = ainda não consultado: o celular usa os streamings do catálogo
        reproduzir: salvo
          ? Object.entries({ ...Object.fromEntries(Object.keys(porBusca).map((s) => [s, { proprio: false }])), ...linksPara(salvo.dados, { temporada, ...e }) })
            .filter(([servico]) => daCasa.includes(servico))
            .map(([servico, { proprio }]) => ({ id: servico, nome: STREAMINGS[servico], proprio }))
          : null,
      }));
    }
    return null;
  }

  let assistindo = null; // o que o app abriu por último, para guardar onde parou

  /**
   * Só vale o vídeo da página que o app abriu. Com outra duração, já é outro episódio ou um anúncio.
   */
  async function anotarProgresso({ servico, tocando, tempo, duracao, idade }) {
    if (assistindo?.servico !== servico || !(duracao > VIDEO_CURTO) || !(idade <= Date.now() - assistindo.quando + 500)) return;
    assistindo.duracao ??= duracao;
    if (Math.abs(assistindo.duracao - duracao) > 2) return;
    if (assistindo.tocando === tocando && Date.now() - assistindo.anotado < RITMO_PROGRESSO) return;
    Object.assign(assistindo, { tocando, anotado: Date.now() });
    await pessoas.anotarProgresso(assistindo.perfil, assistindo, { tempo: Math.round(tempo), duracao: Math.round(duracao) })
      .catch((erro) => console.error('Não anotei onde parou:', erro.message));
  }

  /** Não pode atrapalhar o vídeo que já abriu. */
  async function anotarAberto({ perfil, tipo, id, service, temporada, episodio }, quando) {
    assistindo = null;
    if (typeof perfil !== 'string') return; // aparelho sem perfil escolhido
    try {
      const { titulo, poster, fundo } = await catalogo.titulo({ tipo, id: Number(id) });
      await pessoas.anotarAberto(perfil, {
        tipo, id: Number(id), titulo, poster, fundo, servico: service,
        ...(episodio !== undefined && { temporada: Number(temporada), episodio: Number(episodio) }),
      });
      assistindo = { perfil, tipo, id: Number(id), servico: service, quando, anotado: 0 };
    } catch (erro) {
      console.error('Não anotei no histórico:', erro.message);
    }
  }

  async function atender(req, res) {
    const enviar = (status, tipo, corpo) => {
      res.writeHead(status, { 'Content-Type': `${tipo}; charset=utf-8` });
      res.end(corpo);
    };
    const enviarJson = (status, dados) => enviar(status, 'application/json', JSON.stringify(dados));
    const [caminho, parametros] = req.url.split('?', 2);

    if (caminho === '/') {
      if (!ehDoProprioNotebook(req) || req.headers.host !== `localhost:${PORTA}`) {
        throw new ErroHttp(403, 'Acesso negado.');
      }
      if (req.method !== 'GET') throw new ErroHttp(405, 'Método não permitido.');
      return enviar(200, 'text/html', await paginaInicial(chave, obterIp));
    }

    if (caminho.startsWith('/extensao/')) {
      // Só a extensão deste notebook: conexão local, origem fixa e chave própria, diferente da do celular.
      if (!ehDoProprioNotebook(req) || req.headers.host !== `localhost:${PORTA}` || req.headers.origin !== ORIGEM_EXTENSAO) {
        throw new ErroHttp(403, 'Acesso negado.');
      }
      if (req.method !== 'POST') throw new ErroHttp(405, 'Método não permitido.');
      if (caminho === '/extensao/parear') return enviarJson(200, ponte.parear((await lerJson(req)).versao));
      if (!chaveConfere(req.headers['x-chave-extensao'] ?? '', ponte.chave)) throw new ErroHttp(403, 'Acesso negado.');
      if (caminho === '/extensao/estado') {
        const estado = await lerJson(req);
        const resposta = await ponte.receber(estado);
        await anotarProgresso(estado);
        return enviarJson(200, resposta);
      }
      if (caminho === '/extensao/play') return enviarJson(200, await ponte.darPlay(await lerJson(req)));
      if (caminho === '/extensao/busca') return enviarJson(200, await ponte.receberBusca(await lerJson(req)));
      throw new ErroHttp(404, 'Não encontrado.');
    }

    const partes = /^\/c\/([^/]*)(\/.*)?$/.exec(caminho);
    if (!partes) throw new ErroHttp(404, 'Não encontrado.');
    if (req.headers.origin === ORIGEM_APP && /^\/(api|foto)\//.test(partes[2] ?? '')) {
      res.setHeader('Access-Control-Allow-Origin', ORIGEM_APP);
      res.setHeader('Vary', 'Origin');
    }
    if (!chaveConfere(partes[1], chave)) throw new ErroHttp(403, 'Acesso negado.');

    const rota = `${req.method} ${partes[2] ?? ''}`;
    if (rota === 'GET ') {
      res.writeHead(302, { Location: `/c/${chave}/` });
      return res.end();
    }
    if (req.method === 'GET' && Object.hasOwn(ARQUIVOS, partes[2])) {
      const [arquivo, tipo] = ARQUIVOS[partes[2]];
      if (partes[2] !== '/teste') res.setHeader('Content-Security-Policy', CSP);
      return enviar(200, tipo, await readFile(new URL(arquivo, import.meta.url)));
    }
    const foto = req.method === 'GET' && /^\/foto\/([0-9a-f]{16})\.jpg$/.exec(partes[2]);
    if (foto) {
      const bytes = await pessoas.foto(foto[1]);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
      return res.end(bytes);
    }
    if (rota === 'GET /api/services') {
      return enviarJson(200, SERVICOS.map(({ id, nome, titulo }) => ({ id, nome, titulo })));
    }
    if (rota === 'POST /api/control') {
      const { action } = await lerJson(req);
      if (!ACOES.includes(action)) throw new ErroHttp(400, 'Comando desconhecido.');
      await controle.executar(action);
      return enviarJson(200, { ok: true });
    }
    if (rota === 'POST /api/atualizar') {
      const { tipo, id } = await lerJson(req);
      if (tipoValido(tipo) !== 'movie') throw new ErroHttp(400, 'Só filmes precisam disso. Séries se atualizam a cada 7 dias.');
      await disponibilidade.atualizar(tipo, numero(id, 'id'));
      return enviarJson(200, { ok: true });
    }
    if (rota === 'POST /api/pular') return enviarJson(200, await ponte.definirPular((await lerJson(req)).ligado));
    if (rota === 'GET /api/player') return enviarJson(200, await ponte.paraCelular());
    if (rota === 'POST /api/foto') return enviarJson(200, await pessoas.guardarFoto((await lerJson(req, LIMITE_FOTO)).jpeg));
    if (rota === 'POST /api/lista/item') {
      const corpo = await lerJson(req);
      return enviarJson(200, await pessoas.mudar('lista/item', corpo.dentro ? { ...corpo, titulo: await catalogo.titulo(alvoDoItem(corpo)) } : corpo));
    }
    const mudanca = req.method === 'POST' && partes[2].slice('/api/'.length);
    if (mudanca && Object.hasOwn(MUDANCAS, mudanca)) return enviarJson(200, await pessoas.mudar(mudanca, await lerJson(req)));
    if (rota === 'GET /api/quem') {
      return enviarJson(200, { nome: hostname(), ip: await obterIp().catch(() => null), marca: await pessoas.marca() });
    }
    if (rota === 'POST /api/sincronizar') { // celular no modo offline: manda o que mudou e recebe a casa inteira
      const { ops, token } = await lerJson(req, LIMITE_SINCRONIA);
      const resposta = await pessoas.sincronizar(ops);
      // O celular consulta o catálogo sozinho, com a mesma chave do TMDB. A da MOTN nunca sai do notebook.
      return enviarJson(200, { ...resposta, ...(token === true && { token: (await chaves()).TMDB_TOKEN }) });
    }
    if (rota === 'POST /api/links') { // gasta uma consulta, a pedido da pessoa
      const { tipo, id } = await lerJson(req);
      await disponibilidade.obter(tipoValido(tipo), numero(id, 'id'));
      return enviarJson(200, { ok: true });
    }
    if (rota === 'POST /api/esquecer') { // "Não era este título"
      const { tipo, id, service } = await lerJson(req);
      await ponte.esquecer(tipoValido(tipo), numero(id, 'id'), streamingValido(service));
      return enviarJson(200, { ok: true });
    }
    if (rota === 'POST /api/buscar') {
      const { tipo, id, service, perfil } = await lerJson(req);
      const { titulo, original, ano } = await catalogo.titulo({ tipo: tipoValido(tipo), id: numero(id, 'id') });
      const { link, comTitulo } = linkDeBusca(streamingValido(service), titulo);
      if (service !== 'crunchyroll') { // a extensão não roda na Crunchyroll
        ponte.procurar({ tipo, id: Number(id), servico: service, nomes: [titulo, original].filter(Boolean), ano: ano && Number(ano), digitar: !comTitulo });
      }
      const quando = Date.now();
      await abrir(link).catch((erro) => {
        console.error('Falha ao abrir o navegador:', erro.message);
        throw new ErroHttp(500, 'Não consegui abrir o navegador do notebook.');
      });
      await anotarAberto({ tipo, id, service, perfil }, quando);
      return enviarJson(200, { ok: true, comTitulo, extensao: service !== 'crunchyroll' && ponte.estaConectada() });
    }
    if (rota === 'POST /api/open') {
      const pedido = await lerJson(req);
      const { link, proprio, play } = await escolherLink(pedido);
      const quando = Date.now();
      if (pedido.trocar === true) {
        // Próximo episódio: fecha a aba do anterior, para os dois não tocarem juntos. Na dúvida, ela fica.
        await controle.executar('closetab').then(() => new Promise((ok) => setTimeout(ok, 300)), () => {});
      }
      try {
        if (play) ponte.assistirNaPagina(play);
        else ponte.marcarAbertura(link);
        await abrir(link);
      } catch (erro) {
        console.error('Falha ao abrir o navegador:', erro.message);
        throw new ErroHttp(500, 'Não consegui abrir o navegador do notebook.');
      }
      if (pedido.tipo !== undefined && typeof pedido.perfil === 'string') await anotarAberto(pedido, quando);
      return enviarJson(200, { ok: true, proprio });
    }
    if (req.method === 'GET' && partes[2].startsWith('/api/')) {
      const dados = await consultarCatalogo(partes[2].slice('/api/'.length), new URLSearchParams(parametros));
      if (dados) return enviarJson(200, dados);
    }
    throw new ErroHttp(404, 'Não encontrado.');
  }

  return http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    atender(req, res).catch((erro) => {
      if (!(erro instanceof ErroHttp)) console.error('Erro inesperado:', erro.message);
      if (res.headersSent || res.destroyed) return res.destroy();
      res.writeHead(erro.status ?? 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ erro: erro instanceof ErroHttp ? erro.message : 'Erro no notebook.' }));
    });
  });
}

async function iniciar() {
  const controle = criarControle();
  const servidor = criarServidor({ chave: await carregarChave(), controle });
  process.on('exit', () => controle.encerrar());
  for (const sinal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sinal, () => process.exit());
  servidor.on('error', (erro) => {
    console.error(erro.code === 'EADDRINUSE'
      ? `A porta ${PORTA} já está em uso. O programa já está aberto?`
      : `Não consegui iniciar: ${erro.message}`);
    process.exit(1);
  });
  servidor.listen(PORTA, '0.0.0.0', () => {
    const local = `http://localhost:${PORTA}/`;
    console.log(`Controle Streaming rodando. Abra ${local} neste notebook para ver o QR code.`);
    if (process.platform === 'win32') controle.iniciar(); // já deixa pronto para o primeiro toque
    if (!process.argv.includes('--sem-abrir')) abrirNoNavegador(local).catch((erro) => console.error('Não consegui abrir o navegador:', erro.message));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await iniciar();
