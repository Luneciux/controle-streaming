import { createHash, randomBytes } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarMudanca, casaVazia } from './casa.js';
import { ErroHttp, STREAMINGS } from './comum.js';

const MAX_HISTORICO = 30;
const MAX_FOTO = 150 * 1024;
const MAX_OPS = 100;
const MAX_APLICADAS = 2000;
const ID_FOTO = /^[0-9a-f]{16}$/;

/**
 * Perfis da casa, listas e o que cada um abriu, guardados neste notebook. As regras estão em casa.js.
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
      return { ...casaVazia(), ...JSON.parse(await readFile(arquivo, 'utf8')) };
    } catch (erro) {
      if (erro.code === 'ENOENT') return casaVazia();
      throw erro; // arquivo estragado: melhor falhar do que gravar por cima das listas
    }
  }

  /** Um pedido por vez, porque dois celulares podem mexer juntos. */
  function gravar(fazer) {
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

  /** O que o celular guarda. "aplicadas" é só o controle de repetição deste notebook. */
  function paraCelular({ aplicadas, ...casa }) {
    return { casa, marca: createHash('sha1').update(JSON.stringify(casa)).digest('hex') };
  }

  /** Foto já reduzida pelo celular. Confere o conteúdo, e não só o que o celular diz. */
  async function guardarFoto(base64, id = randomBytes(8).toString('hex')) {
    const bytes = typeof base64 === 'string' ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
    const jpeg = bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
    if (!jpeg || bytes.length > MAX_FOTO || !ID_FOTO.test(id)) throw new ErroHttp(400, 'Não consegui usar essa foto. Tente outra.');
    await mkdir(pastaFotos, { recursive: true });
    await writeFile(path.join(pastaFotos, `${id}.jpg`), bytes, { flag: 'wx' }).catch((erro) => { if (erro.code !== 'EEXIST') throw erro; });
    return { avatar: `foto:${id}` };
  }

  return {
    guardarFoto,

    async tudo() {
      const { streamings, perfis, listas } = await ler();
      return { streamings, perfis, listas };
    },

    async assinados() {
      return (await ler()).streamings ?? Object.keys(STREAMINGS);
    },

    async foto(id) {
      if (!ID_FOTO.test(id)) throw new ErroHttp(404, 'Não encontrado.');
      return readFile(path.join(pastaFotos, `${id}.jpg`)).catch(() => { throw new ErroHttp(404, 'Não encontrado.'); });
    },

    async historico(perfil) {
      return (await ler()).historico[perfil] ?? [];
    },

    mudar: (rota, corpo) => gravar((dados) => aplicarMudanca(dados, rota, corpo, agora())),

    /** Muda quando qualquer coisa da casa muda: o celular sabe se precisa sincronizar. */
    async marca() {
      return paraCelular(await ler()).marca;
    },

    /**
     * Aplica, na ordem, o que um celular fez longe do notebook. Uma mudança repetida não vale duas vezes.
     * A que não cabe mais, como pôr um título em uma lista apagada, volta em "recusadas" e não para as outras.
     */
    async sincronizar(ops) {
      if (!Array.isArray(ops) || ops.length > MAX_OPS || !ops.every((o) => typeof o?.id === 'string' && /^[0-9a-f]{16}$/.test(o.id) && o.corpo && typeof o.corpo === 'object')) {
        throw new ErroHttp(400, 'Pedido inválido.');
      }
      if (!ops.length) return { ...paraCelular(await ler()), recusadas: [] };
      const recusadas = [];
      for (const { id, corpo } of ops.filter((o) => o.rota === 'foto')) {
        await guardarFoto(corpo.jpeg, corpo.id).catch((erro) => {
          if (!(erro instanceof ErroHttp)) throw erro;
          recusadas.push({ id, erro: erro.message });
        });
      }
      const outras = ops.filter((o) => o.rota !== 'foto');
      const resposta = await gravar((dados) => {
        const feitas = new Set(dados.aplicadas);
        for (const { id, rota, corpo, em } of outras) {
          if (feitas.has(id)) continue;
          feitas.add(id);
          try {
            aplicarMudanca(dados, rota, corpo, Math.min(Number(em) || agora(), agora()));
          } catch (erro) {
            if (!(erro instanceof ErroHttp)) throw erro;
            recusadas.push({ id, erro: erro.message });
          }
        }
        dados.aplicadas = [...feitas].slice(-MAX_APLICADAS);
        return paraCelular(dados);
      });
      return { ...resposta, recusadas };
    },

    /** Onde o vídeo parou, em segundos. */
    anotarProgresso: (perfil, { tipo, id }, { tempo, duracao }) => gravar((dados) => {
      const item = dados.historico[perfil]?.find((h) => h.tipo === tipo && h.id === id);
      if (item) item.progresso = { tempo, duracao };
    }),

    /** O que o perfil abriu por último, para continuar e para recomendar. */
    anotarAberto: (perfil, titulo) => gravar((dados) => {
      if (!dados.perfis.some((p) => p.id === perfil)) return;
      const historico = dados.historico[perfil] ?? [];
      const mesmo = historico.find((h) => h.tipo === titulo.tipo && h.id === titulo.id);
      const continua = mesmo?.temporada === titulo.temporada && mesmo?.episodio === titulo.episodio;
      const antes = historico.filter((h) => h !== mesmo);
      dados.historico[perfil] = [{ ...titulo, ...(continua && mesmo?.progresso && { progresso: mesmo.progresso }), em: agora() }, ...antes].slice(0, MAX_HISTORICO);
    }),
  };
}
