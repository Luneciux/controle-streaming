/**
 * Regras dos perfis e das listas. São as mesmas no notebook e no celular em modo offline,
 * que aplica aqui o que ainda não enviou. Nada aqui pode depender do Node.
 */
import { ErroHttp, numero, STREAMINGS, tipoValido } from './comum.js';

const MAX_PERFIS = 8;
const MAX_LISTAS = 50;
const MAX_ITENS = 300;
const MAX_LIXEIRA = 10;
// Uma imagem do TMDB ou uma foto enviada pelo celular.
const IMAGEM = /^(\/[\w-]+\.(jpg|png)|foto:[0-9a-f]{16})$/;
const POSTER = /^\/[\w-]+\.(jpg|png)$/;
const ID = /^[0-9a-f]{8}$/;

/** streamings = null: a casa ainda não disse o que assina. */
export const casaVazia = () => ({ streamings: null, perfis: [], listas: [], historico: {}, lixeira: [] });

function nomeValido(nome, max) {
  const limpo = typeof nome === 'string' ? nome.replace(/\s+/g, ' ').trim() : '';
  if (!limpo || limpo.length > max) throw new ErroHttp(400, `Escreva um nome com até ${max} letras.`);
  return limpo;
}

function achar(lista, id, nome) {
  const item = lista.find((x) => x.id === id);
  if (!item) throw new ErroHttp(404, `${nome} não existe mais. Atualize a página.`);
  return item;
}

function listaDoDono(dados, id, perfil) {
  const lista = achar(dados.listas, id, 'Essa lista');
  if (lista.dono !== perfil) throw new ErroHttp(403, 'Só quem criou a lista pode fazer isso.');
  return lista;
}

/** O id de um perfil ou lista nova pode vir do celular, que cria sem o notebook. */
function idNovo(novo) {
  if (novo === undefined) return globalThis.crypto.getRandomValues(new Uint8Array(4)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '');
  if (!ID.test(novo)) throw new ErroHttp(400, 'Pedido inválido.');
  return novo;
}

export const alvoDoItem = ({ tipo, id }) => ({ tipo: tipoValido(tipo), id: numero(id, 'id') });

/** Põe, tira, marca como visto ou muda de lugar. Todos podem mexer em qualquer lista, e cada título guarda quem pôs. */
function mudarItem(dados, { lista: idLista, perfil, tipo, id, dentro, visto, passo, titulo }, em) {
  const alvo = alvoDoItem({ tipo, id });
  const lista = achar(dados.listas, idLista, 'Essa lista');
  const de = lista.itens.findIndex((i) => i.tipo === alvo.tipo && i.id === alvo.id);
  if (visto !== undefined) {
    if (de < 0) throw new ErroHttp(404, 'Esse título não está mais na lista.');
    lista.itens[de].visto = visto === true;
  } else if (passo !== undefined) { // sobe (-1) ou desce (1)
    const para = de + (passo < 0 ? -1 : 1);
    if (de >= 0 && para >= 0 && para < lista.itens.length) [lista.itens[de], lista.itens[para]] = [lista.itens[para], lista.itens[de]];
  } else if (dentro) {
    achar(dados.perfis, perfil, 'Esse perfil');
    if (de >= 0) return;
    if (lista.itens.length >= MAX_ITENS) throw new ErroHttp(409, 'Essa lista está cheia.');
    lista.itens.unshift({
      ...alvo, titulo: nomeValido(String(titulo?.titulo ?? '').slice(0, 300), 300),
      ano: /^\d{4}$/.test(titulo.ano ?? '') ? titulo.ano : null, poster: POSTER.test(titulo.poster ?? '') ? titulo.poster : null,
      por: perfil, em, visto: false,
    });
    lista.usadaEm = em;
  } else if (de >= 0) lista.itens.splice(de, 1);
}

/** O nome de cada mudança é o caminho dela na API. Quando dá erro, os dados ficam como estavam. */
export const MUDANCAS = {
  streamings(dados, { streamings }) {
    if (!Array.isArray(streamings)) throw new ErroHttp(400, 'Pedido inválido.');
    const validos = Object.keys(STREAMINGS).filter((s) => streamings.includes(s));
    if (!validos.length || validos.length !== streamings.length) throw new ErroHttp(400, 'Escolha pelo menos um streaming da lista.');
    dados.streamings = validos;
  },

  perfil(dados, { id, novo, nome, avatar }) {
    const limpo = nomeValido(nome, 20);
    if (typeof avatar !== 'string' || !IMAGEM.test(avatar)) throw new ErroHttp(400, 'Escolha uma foto.');
    if (id !== undefined) return Object.assign(achar(dados.perfis, id, 'Esse perfil'), { nome: limpo, avatar });
    if (dados.perfis.length >= MAX_PERFIS) throw new ErroHttp(409, `Dá para ter até ${MAX_PERFIS} perfis.`);
    const perfil = { id: idNovo(novo), nome: limpo, avatar };
    if (dados.perfis.some((p) => p.id === perfil.id)) throw new ErroHttp(409, 'Esse perfil já existe.');
    dados.perfis.push(perfil);
    return perfil;
  },

  lista(dados, { id, novo, nome, perfil }, em) {
    const limpo = nomeValido(nome, 40);
    achar(dados.perfis, perfil, 'Esse perfil');
    if (id !== undefined) return Object.assign(listaDoDono(dados, id, perfil), { nome: limpo });
    if (dados.listas.length >= MAX_LISTAS) throw new ErroHttp(409, `Dá para ter até ${MAX_LISTAS} listas.`);
    const lista = { id: idNovo(novo), nome: limpo, dono: perfil, criadaEm: em, usadaEm: em, itens: [] };
    if ([...dados.listas, ...dados.lixeira].some((l) => l.id === lista.id)) throw new ErroHttp(409, 'Essa lista já existe.');
    dados.listas.unshift(lista);
    return lista;
  },

  'lista/apagar'(dados, { id, perfil }) {
    const lista = listaDoDono(dados, id, perfil);
    dados.listas = dados.listas.filter((l) => l !== lista);
    dados.lixeira = [lista, ...dados.lixeira].slice(0, MAX_LIXEIRA);
  },

  /** Desfaz o apagar. */
  'lista/restaurar'(dados, { id, perfil }) {
    const lista = achar(dados.lixeira, id, 'Essa lista');
    if (lista.dono !== perfil) throw new ErroHttp(403, 'Só quem criou a lista pode fazer isso.');
    dados.lixeira = dados.lixeira.filter((l) => l !== lista);
    dados.listas.unshift(lista);
  },

  'lista/item': mudarItem,
};

/** Muda os dados no lugar e devolve a resposta da API. */
export function aplicarMudanca(dados, rota, corpo, em) {
  if (!Object.hasOwn(MUDANCAS, rota)) throw new ErroHttp(400, 'Pedido inválido.');
  return MUDANCAS[rota](dados, corpo, em) ?? { ok: true };
}
