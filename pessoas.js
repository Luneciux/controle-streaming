import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErroHttp, STREAMINGS } from './comum.js';

const MAX_PERFIS = 8;
const MAX_LISTAS = 50;
const MAX_ITENS = 300;
const MAX_HISTORICO = 30;
const MAX_LIXEIRA = 10;
const MAX_FOTO = 150 * 1024;
// Uma imagem do TMDB ou uma foto enviada pelo celular.
const IMAGEM = /^(\/[\w-]+\.(jpg|png)|foto:[0-9a-f]{16})$/;

const vazio = () => ({ streamings: null, perfis: [], listas: [], historico: {}, lixeira: [] });

/**
 * Perfis da casa, listas e o que cada um abriu, guardados só neste notebook.
 * Perfil diz quem é quem, mas não é senha: quem tem o QR code usa qualquer um.
 */
export function criarPessoas({
  agora = Date.now,
  arquivo = fileURLToPath(new URL('./dados/pessoas.json', import.meta.url)),
} = {}) {
  const pastaFotos = path.join(path.dirname(arquivo), 'fotos');
  let fila = Promise.resolve();

  async function ler() {
    try {
      return { ...vazio(), ...JSON.parse(await readFile(arquivo, 'utf8')) };
    } catch (erro) {
      if (erro.code === 'ENOENT') return vazio();
      throw erro; // arquivo estragado: melhor falhar do que gravar por cima das listas
    }
  }

  /** Um pedido por vez, porque dois celulares podem mexer juntos. */
  function mudar(fazer) {
    const vez = fila.then(async () => {
      const dados = await ler();
      const saida = fazer(dados);
      await mkdir(path.dirname(arquivo), { recursive: true });
      await copyFile(arquivo, `${arquivo}.bak`).catch((erro) => { if (erro.code !== 'ENOENT') throw erro; });
      await writeFile(`${arquivo}.tmp`, JSON.stringify(dados, null, 1));
      await rename(`${arquivo}.tmp`, arquivo);
      return saida;
    });
    fila = vez.catch(() => {});
    return vez;
  }

  const novoId = () => randomBytes(4).toString('hex');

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

  return {
    /** streamings = null: a casa ainda não disse o que assina. */
    async tudo() {
      const { streamings, perfis, listas } = await ler();
      return { streamings, perfis, listas };
    },

    async assinados() {
      return (await ler()).streamings ?? Object.keys(STREAMINGS);
    },

    salvarStreamings: ({ streamings }) => mudar((dados) => {
      if (!Array.isArray(streamings)) throw new ErroHttp(400, 'Pedido inválido.');
      const validos = Object.keys(STREAMINGS).filter((s) => streamings.includes(s));
      if (!validos.length || validos.length !== streamings.length) throw new ErroHttp(400, 'Escolha pelo menos um streaming da lista.');
      dados.streamings = validos;
    }),

    /** Foto já reduzida pelo celular. Confere o conteúdo, e não só o que o celular diz. */
    async guardarFoto(base64) {
      const bytes = typeof base64 === 'string' ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
      const jpeg = bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
      if (!jpeg || bytes.length > MAX_FOTO) throw new ErroHttp(400, 'Não consegui usar essa foto. Tente outra.');
      const id = randomBytes(8).toString('hex');
      await mkdir(pastaFotos, { recursive: true });
      await writeFile(path.join(pastaFotos, `${id}.jpg`), bytes);
      return { avatar: `foto:${id}` };
    },

    async foto(id) {
      if (!/^[0-9a-f]{16}$/.test(id)) throw new ErroHttp(404, 'Não encontrado.');
      return readFile(path.join(pastaFotos, `${id}.jpg`)).catch(() => { throw new ErroHttp(404, 'Não encontrado.'); });
    },

    async historico(perfil) {
      return (await ler()).historico[perfil] ?? [];
    },

    salvarPerfil: ({ id, nome, avatar }) => mudar((dados) => {
      const limpo = nomeValido(nome, 20);
      if (typeof avatar !== 'string' || !IMAGEM.test(avatar)) throw new ErroHttp(400, 'Escolha uma foto.');
      if (id !== undefined) return Object.assign(achar(dados.perfis, id, 'Esse perfil'), { nome: limpo, avatar });
      if (dados.perfis.length >= MAX_PERFIS) throw new ErroHttp(409, `Dá para ter até ${MAX_PERFIS} perfis.`);
      const perfil = { id: novoId(), nome: limpo, avatar };
      dados.perfis.push(perfil);
      return perfil;
    }),

    salvarLista: ({ id, nome, perfil }) => mudar((dados) => {
      const limpo = nomeValido(nome, 40);
      achar(dados.perfis, perfil, 'Esse perfil');
      if (id !== undefined) return Object.assign(listaDoDono(dados, id, perfil), { nome: limpo });
      if (dados.listas.length >= MAX_LISTAS) throw new ErroHttp(409, `Dá para ter até ${MAX_LISTAS} listas.`);
      const lista = { id: novoId(), nome: limpo, dono: perfil, criadaEm: agora(), usadaEm: agora(), itens: [] };
      dados.listas.unshift(lista);
      return lista;
    }),

    apagarLista: ({ id, perfil }) => mudar((dados) => {
      const lista = listaDoDono(dados, id, perfil);
      dados.listas = dados.listas.filter((l) => l !== lista);
      dados.lixeira = [lista, ...dados.lixeira].slice(0, MAX_LIXEIRA);
    }),

    /** Desfaz o apagar. */
    restaurarLista: ({ id, perfil }) => mudar((dados) => {
      const lista = achar(dados.lixeira, id, 'Essa lista');
      if (lista.dono !== perfil) throw new ErroHttp(403, 'Só quem criou a lista pode fazer isso.');
      dados.lixeira = dados.lixeira.filter((l) => l !== lista);
      dados.listas.unshift(lista);
    }),

    /** Os dois podem pôr e tirar de qualquer lista. Cada título guarda quem pôs. */
    porNaLista: ({ lista: id, perfil, titulo }) => mudar((dados) => {
      const lista = achar(dados.listas, id, 'Essa lista');
      achar(dados.perfis, perfil, 'Esse perfil');
      if (lista.itens.some((i) => i.tipo === titulo.tipo && i.id === titulo.id)) return;
      if (lista.itens.length >= MAX_ITENS) throw new ErroHttp(409, 'Essa lista está cheia.');
      const { tipo, id: idTitulo, titulo: nome, ano, poster } = titulo;
      lista.itens.unshift({ tipo, id: idTitulo, titulo: nome, ano, poster, por: perfil, em: agora(), visto: false });
      lista.usadaEm = agora();
    }),

    tirarDaLista: ({ lista: id, tipo, titulo }) => mudar((dados) => {
      const lista = achar(dados.listas, id, 'Essa lista');
      lista.itens = lista.itens.filter((i) => i.tipo !== tipo || i.id !== titulo);
    }),

    marcarVisto: ({ lista: id, tipo, titulo, visto }) => mudar((dados) => {
      const item = achar(dados.listas, id, 'Essa lista').itens.find((i) => i.tipo === tipo && i.id === titulo);
      if (!item) throw new ErroHttp(404, 'Esse título não está mais na lista.');
      item.visto = visto === true;
    }),

    /** Sobe (-1) ou desce (1) um título na lista. */
    mover: ({ lista: id, tipo, titulo, passo }) => mudar((dados) => {
      const { itens } = achar(dados.listas, id, 'Essa lista');
      const de = itens.findIndex((i) => i.tipo === tipo && i.id === titulo);
      const para = de + (passo < 0 ? -1 : 1);
      if (de < 0 || para < 0 || para >= itens.length) return;
      [itens[de], itens[para]] = [itens[para], itens[de]];
    }),

    /** Onde o vídeo parou, em segundos. */
    anotarProgresso: (perfil, { tipo, id }, { tempo, duracao }) => mudar((dados) => {
      const item = dados.historico[perfil]?.find((h) => h.tipo === tipo && h.id === id);
      if (item) item.progresso = { tempo, duracao };
    }),

    /** O que o perfil abriu por último, para continuar e para recomendar. */
    anotarAberto: (perfil, titulo) => mudar((dados) => {
      if (!dados.perfis.some((p) => p.id === perfil)) return;
      const historico = dados.historico[perfil] ?? [];
      const mesmo = historico.find((h) => h.tipo === titulo.tipo && h.id === titulo.id);
      const continua = mesmo?.temporada === titulo.temporada && mesmo?.episodio === titulo.episodio;
      const antes = historico.filter((h) => h !== mesmo);
      dados.historico[perfil] = [{ ...titulo, ...(continua && mesmo?.progresso && { progresso: mesmo.progresso }), em: agora() }, ...antes].slice(0, MAX_HISTORICO);
    }),
  };
}
