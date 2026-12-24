import { readFile } from 'node:fs/promises';

const ARQUIVO_ENV = new URL('./.env', import.meta.url);
const DOMINIOS = ['netflix.com', 'primevideo.com', 'hbomax.com', 'crunchyroll.com', 'disneyplus.com'];

/** Os streamings assinados. Os ids são os mesmos da Streaming Availability API. */
export const STREAMINGS = {
  netflix: 'Netflix',
  prime: 'Prime Video',
  hbo: 'HBO Max',
  disney: 'Disney+',
  crunchyroll: 'Crunchyroll',
};

export class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

/** Devolve o link normalizado, ou lança ErroHttp 400. */
export function validarLink(texto) {
  let url;
  try {
    url = new URL(String(texto).trim());
  } catch {
    throw new ErroHttp(400, 'Isso não parece um link válido.');
  }
  if (url.protocol !== 'https:') throw new ErroHttp(400, 'O link precisa começar com https://.');
  if (url.username || url.password) throw new ErroHttp(400, 'O link não pode ter usuário ou senha.');
  if (url.port) throw new ErroHttp(400, 'O link não pode ter número de porta.');
  if (!DOMINIOS.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`))) {
    throw new ErroHttp(400, 'Só aceito links da Netflix, Prime Video, HBO Max, Disney+ e Crunchyroll.');
  }
  return url.href;
}

// HBO Max e Disney+ não têm endereço de busca confirmado: abre a página inicial.
const PAGINAS_DE_BUSCA = {
  netflix: 'https://www.netflix.com/search?q=',
  prime: 'https://www.primevideo.com/search?phrase=',
  crunchyroll: 'https://www.crunchyroll.com/search?q=',
};
const PAGINAS_INICIAIS = { hbo: 'https://play.hbomax.com/', disney: 'https://www.disneyplus.com/home' };

/** Para quando não há link direto: { link, comTitulo }. comTitulo = false abre só a página inicial. */
export function linkDeBusca(servico, titulo) {
  const busca = PAGINAS_DE_BUSCA[servico];
  return { link: validarLink(busca ? busca + encodeURIComponent(titulo) : PAGINAS_INICIAIS[servico]), comTitulo: Boolean(busca) };
}

/** Lê o .env a cada uso, para valer sem reiniciar o programa. */
export async function lerChaves(arquivo = ARQUIVO_ENV) {
  let texto = '';
  try {
    texto = await readFile(arquivo, 'utf8');
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw erro;
  }
  const chaves = { TMDB_TOKEN: '', MOTN_KEY: '' };
  for (const linha of texto.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const partes = /^\s*(TMDB_TOKEN|MOTN_KEY)\s*=(.*)$/.exec(linha);
    if (partes) chaves[partes[1]] = partes[2].trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  }
  return chaves;
}
