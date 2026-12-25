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

export function numero(valor, nome, { min = 1, max = 99_999_999 } = {}) {
  const n = /^\d{1,8}$/.test(String(valor)) ? Number(valor) : NaN;
  if (!(n >= min && n <= max)) throw new ErroHttp(400, `Valor inválido: ${nome}.`);
  return n;
}

export function tipoValido(tipo) {
  if (tipo !== 'movie' && tipo !== 'tv') throw new ErroHttp(400, 'Valor inválido: tipo.');
  return tipo;
}

export function streamingValido(id) {
  if (typeof id !== 'string' || !Object.hasOwn(STREAMINGS, id)) throw new ErroHttp(400, 'Streaming desconhecido.');
  return id;
}
