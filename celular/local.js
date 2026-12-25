/**
 * Modo offline, só na versão hospedada. O catálogo vem direto do TMDB, e as listas ficam no celular.
 * O notebook entra para reproduzir e para sincronizar.
 *
 * Guardado no celular:
 *   par   { chave, enderecos, nome, token, marca }  o notebook conectado
 *   base  a casa, como estava no notebook na última sincronização
 *   fila  o que mudou aqui depois disso. A tela mostra sempre base + fila.
 */
import { aplicarMudanca, casaVazia } from '../casa.js';
import { criarCatalogo } from '../catalogo.js';
import { STREAMINGS } from '../comum.js';
import { criarConsultas } from '../consultas.js';
import { ganchos } from './base.js';
import { ler, mexer } from './guarda.js';

const PORTA = 8765;
const ESPERA_CONEXAO = 4000;
const ESPERA_COMANDO = 40_000; // o primeiro Assistir consulta a fonte de links
const LOTE = { ops: 50, letras: 600_000 };
const MUDANCAS = ['streamings', 'perfil', 'foto', 'lista', 'lista/apagar', 'lista/restaurar', 'lista/item'];
const REDE_DE_CASA = /^(192\.168\.\d{1,3}\.\d{1,3}|10(\.\d{1,3}){3}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|127\.0\.0\.1)$/;

const sortear = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- Falar com o notebook ---------- */

let endereco = null; // o que respondeu por último

/** O Chrome só deixa uma página da internet falar com a rede de casa depois que a pessoa permite. */
async function permissao() {
  try {
    return (await navigator.permissions.query({ name: 'local-network' })).state;
  } catch {
    return 'desconhecida'; // navegador que não conhece essa permissão
  }
}

async function chamar(host, chave, caminho, corpo, espera) {
  let resposta;
  const opcoes = {
    ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }), // sem Content-Type, para não exigir uma consulta prévia
    signal: AbortSignal.timeout(espera),
    targetAddressSpace: host.startsWith('127.') ? 'loopback' : 'local',
  };
  try {
    resposta = await fetch(`http://${host}:${PORTA}/c/${chave}/${caminho}`, opcoes);
  } catch {
    throw new Error('Não consegui falar com o notebook. Confira se ele está ligado, com o programa aberto e no mesmo Wi-Fi.');
  }
  if (resposta.ok && caminho.startsWith('foto/')) return resposta.blob();
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.status === 403) throw new Error('Este celular não está mais conectado a esse notebook. Leia o QR code de novo e habilite o modo offline.');
  if (!resposta.ok) throw new Error(dados.erro || 'Algo deu errado no notebook.');
  return dados;
}

async function noNotebook(caminho, corpo, espera = ESPERA_COMANDO) {
  const { par } = await ler('par');
  if (!par || !endereco) throw new Error('O notebook está desligado ou fora do Wi-Fi.');
  return chamar(endereco, par.chave, caminho, corpo, espera);
}

/** Procura o notebook nos endereços conhecidos e, se algo mudou de um dos lados, sincroniza. */
async function quem({ toque }) {
  const { par, fila } = await ler('par', 'fila');
  if (!par) throw new Error('Nenhum notebook conectado.');
  const estado = await permissao();
  if (estado === 'denied') throw new Error('O Chrome está bloqueando a rede local.');
  if (estado === 'prompt' && !toque) throw new Error('Toque em Conectar e permita o acesso à rede local.');
  const espera = toque && estado !== 'granted' ? 60_000 : ESPERA_CONEXAO; // dá tempo de responder ao pedido do Chrome
  const { host, dados } = await Promise.any([...new Set(par.enderecos)].map(async (h) => (
    { host: h, dados: await chamar(h, par.chave, 'api/quem', null, espera) }
  ))).catch((erro) => {
    endereco = null;
    throw erro.errors?.find((e) => e.message.startsWith('Este celular')) ?? erro.errors?.[0] ?? erro;
  });
  endereco = host;
  // O roteador pode trocar o endereço do notebook. O nome dele continua o mesmo.
  const enderecos = [dados.ip, host, /^[\w-]+$/.test(dados.nome) && `${dados.nome.toLowerCase()}.local`].filter(Boolean);
  await mexer(['par'], (v) => { if (v.par?.chave === par.chave) Object.assign(v.par, { nome: dados.nome, enderecos: [...new Set(enderecos)] }); });
  if (dados.marca !== par.marca || fila?.length || !tokenRenovado) await sincronizar().catch((erro) => console.error('Não sincronizei:', erro.message));
  return dados;
}

/* ---------- Sincronizar ---------- */

let andando = null;
let tokenRenovado = false; // uma vez por abertura do app

function sincronizar() {
  andando ??= navigator.locks.request('sincronizar', enviarTudo).finally(() => { andando = null; });
  return andando;
}

async function enviarTudo() {
  const recusadas = [];
  let mudou = false;
  let resta = true;
  while (resta) {
    const { par, fila = [] } = await ler('par', 'fila');
    let letras = 0;
    const lote = fila.slice(0, LOTE.ops).filter((op, n) => (letras += JSON.stringify(op).length) < LOTE.letras || n === 0);
    const resposta = await noNotebook('api/sincronizar', { ops: lote, token: !tokenRenovado }, ESPERA_COMANDO);
    const enviadas = new Set(lote.map((op) => op.id));
    recusadas.push(...resposta.recusadas);
    mudou ||= resposta.marca !== par.marca;
    resta = await mexer(['par', 'base', 'fila'], (v) => {
      if (v.par?.chave !== par.chave) return false; // trocou de notebook no meio
      v.base = resposta.casa;
      v.fila = (v.fila ?? []).filter((op) => !enviadas.has(op.id));
      v.par.marca = resposta.marca;
      if (resposta.token) v.par.token = resposta.token;
      return v.fila.length > 0;
    });
    tokenRenovado = true;
  }
  await baixarFotos();
  if (mudou || recusadas.length) ganchos.aoSincronizar(recusadas);
}

async function baixarFotos() {
  const { base } = await ler('base');
  for (const { avatar } of base.perfis.filter((p) => p.avatar.startsWith('foto:'))) {
    if ((await ler(avatar))[avatar]) continue;
    const foto = await noNotebook(`foto/${avatar.slice(5)}.jpg`).catch(() => null); // sem a foto, aparece a inicial
    if (foto) await mexer([avatar], (v) => { v[avatar] = foto; });
  }
}

/* ---------- Pessoas e listas, neste celular ---------- */

function somar(base, fila = []) {
  const casa = base ?? casaVazia();
  for (const op of fila) {
    if (op.rota === 'foto') continue;
    try {
      aplicarMudanca(casa, op.rota, op.corpo, op.em);
    } catch { /* não cabe mais; o notebook recusa e avisa */ }
  }
  return casa;
}

async function lerCasa() {
  const { base, fila } = await ler('base', 'fila');
  return somar(base, fila);
}

const pessoas = {
  async tudo() {
    const { streamings, perfis, listas } = await lerCasa();
    return { streamings, perfis, listas };
  },
  historico: async (perfil) => (await lerCasa()).historico[perfil] ?? [],
  assinados: async () => (await lerCasa()).streamings ?? Object.keys(STREAMINGS),
};

async function mudar(rota, corpo) {
  const op = { id: sortear(8), rota, corpo, em: Date.now() };
  let foto = null;
  if (rota === 'foto') {
    corpo = op.corpo = { id: sortear(8), jpeg: corpo.jpeg };
    foto = `foto:${corpo.id}`;
  } else if ((rota === 'perfil' || rota === 'lista') && corpo.id === undefined) {
    corpo = op.corpo = { ...corpo, novo: sortear(4) }; // o id nasce aqui e vale também no notebook
  } else if (rota === 'lista/item' && corpo.dentro) {
    const { tipo, id, titulo, ano, poster } = await catalogo.titulo(corpo);
    op.corpo = { ...corpo, titulo: { tipo, id, titulo, ano, poster } };
  }
  const blob = foto && await (await fetch(`data:image/jpeg;base64,${corpo.jpeg}`)).blob();
  const saida = await mexer(foto ? ['base', 'fila', foto] : ['base', 'fila'], (v) => {
    const resposta = foto ? { avatar: foto } : aplicarMudanca(somar(structuredClone(v.base), v.fila), rota, op.corpo, op.em);
    v.fila = [...v.fila ?? [], op];
    if (foto) v[foto] = blob;
    return resposta;
  });
  if (endereco) sincronizar().catch(() => {}); // se não der agora, vai na próxima conexão
  return saida;
}

const catalogo = criarCatalogo({
  assinados: pessoas.assinados,
  chaves: async () => ({ TMDB_TOKEN: (await ler('par')).par?.token }),
});
const consultar = criarConsultas({ catalogo, pessoas });

/* ---------- As mesmas rotas do notebook ---------- */

ganchos.atender = async (endereco_, corpo, opcoes = {}) => {
  const [caminho, busca] = endereco_.split('?', 2);
  if (caminho === 'quem') return quem(opcoes);
  if (corpo && MUDANCAS.includes(caminho)) return mudar(caminho, corpo);
  if (corpo) {
    if (caminho === 'open' || caminho === 'buscar') await andando?.catch(() => {}); // o perfil precisa existir lá
    return noNotebook(`api/${caminho}`, corpo);
  }
  const temporada = /^temporada\/(\d{1,8})\/(\d{1,3})$/.exec(caminho);
  if (temporada && !endereco) {
    return (await catalogo.episodios({ id: temporada[1], temporada: temporada[2] })).map((e) => ({ ...e, reproduzir: null }));
  }
  return await consultar(caminho, new URLSearchParams(busca)) ?? noNotebook(`api/${endereco_}`);
};

const enderecos = new Map();
ganchos.foto = async (avatar) => {
  if (!enderecos.has(avatar)) {
    const foto = (await ler(avatar))[avatar];
    if (!foto) throw new Error('Sem foto.');
    enderecos.set(avatar, URL.createObjectURL(foto));
  }
  return enderecos.get(avatar);
};

/** Conectado a um notebook e com a primeira cópia da casa. */
export const pareado = async () => Boolean((await ler('par')).par?.marca);
export const nomeDoNotebook = async () => (await ler('par')).par?.nome ?? null;
ganchos.pendentes = async () => ((await ler('fila')).fila ?? []).length;
export const enderecoValido = (host, chave) => REDE_DE_CASA.test(host) && /^[0-9a-f]{32}$/.test(chave);

/** Primeira conexão, com o endereço e a chave que o app do notebook passou. Só guarda se o notebook responder. */
export async function parear(host, chave) {
  if (!enderecoValido(host, chave)) throw new Error('Esse endereço não é de um notebook da sua rede.');
  if (await permissao() === 'denied') throw new Error('O Chrome está bloqueando a rede local.');
  await chamar(host, chave, 'api/quem', null, 60_000);
  const { par, fila } = await ler('par', 'fila');
  const outro = par && par.chave !== chave;
  if (outro && fila?.length && !confirm('Este celular tem mudanças que não chegaram ao outro notebook. Trocar mesmo assim e perder essas mudanças?')) return false;
  await mexer(['par', 'base', 'fila'], (v) => {
    if (outro || !par) Object.assign(v, { par: { chave }, base: casaVazia(), fila: [] });
    v.par.enderecos = [host, ...v.par.enderecos ?? []];
  });
  endereco = host;
  await sincronizar();
  navigator.storage?.persist?.().catch(() => {}); // pede para o sistema não apagar as listas
  return true;
}
