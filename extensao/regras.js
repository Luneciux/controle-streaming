/**
 * Diz se um botão é de pular abertura, resumo ou anúncio, pelo texto dele.
 * O texto precisa bater inteiro. Assim ficam de fora "Pular para o conteúdo",
 * "Pular 10 segundos" e contagens como "Pular em 5", que o site ainda não liberou.
 */
globalThis.ehDePular = (texto) => {
  const limpo = (texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return /^(pular|skip)( (a |o |the |this )?(abertura|introducao|intro|introduction|opening|recapitulacao|recap|resumo|anuncios?|comercial|comerciais|ads?|trailer|previa|preview|promo))?$/.test(limpo);
};

/** Por streaming: domínio e atributos que só existem em botões de pular. */
globalThis.STREAMINGS_DA_EXTENSAO = {
  netflix: { dominio: 'netflix.com', seletor: '[data-uia="player-skip-intro"], [data-uia="player-skip-recap"], [data-uia="player-skip-preplay"]' },
  prime: { dominio: 'primevideo.com', seletor: '.atvwebplayersdk-skipelement-button' },
  hbo: { dominio: 'hbomax.com', seletor: null },
  disney: { dominio: 'disneyplus.com', seletor: null },
};

/** Procura também dentro dos componentes da página (shadow DOM). */
globalThis.procurarTudo = function* (raiz, busca) {
  yield* raiz.querySelectorAll(busca);
  for (const el of raiz.querySelectorAll('*')) if (el.shadowRoot) yield* procurarTudo(el.shadowRoot, busca);
};

globalThis.estaVisivel = (el, naTela = true) => {
  const { width, height, top, left, bottom, right } = el.getBoundingClientRect();
  return width > 0 && height > 0 && (!naTela || (bottom > 0 && right > 0 && top < innerHeight && left < innerWidth))
    && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
};

globalThis.streamingDaPagina = (hostname) => Object.keys(STREAMINGS_DA_EXTENSAO)
  .find((id) => hostname === STREAMINGS_DA_EXTENSAO[id].dominio || hostname.endsWith(`.${STREAMINGS_DA_EXTENSAO[id].dominio}`)) ?? null;

/** Compara títulos sem acentos nem pontuação. */
globalThis.simplificar = (texto) => (texto ?? '').normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
  .replaceAll('&', ' e ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Página de título de cada streaming: [endereço, tipo conforme o endereço]. O grupo "id" identifica o título. */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PAGINAS_DE_TITULO = {
  netflix: /^\/(?:[a-z-]{2,5}\/)?(?:title|watch)\/(?<id>\d{4,12})\/?$/,
  prime: /^\/(?:[\w-]+\/)*detail\/(?:[^/]+\/)?(?<id>[A-Z0-9]{10,30})(?:\/|$)/,
  hbo: new RegExp(`^/(?:[a-z-]{2,5}/)?(?<forma>movie|show|mini-series)/(?:[^/]+/)?(?<id>${UUID})/?$`),
  disney: new RegExp(`^/(?:[a-z-]{2,5}/)?browse/entity-(?<id>${UUID})/?$`),
};
globalThis.lerPaginaDeTitulo = (servico, href) => {
  let url;
  try { url = new URL(href); } catch { return null; }
  if (url.protocol !== 'https:' || streamingDaPagina(url.hostname) !== servico) return null;
  const { id, forma } = PAGINAS_DE_TITULO[servico].exec(url.pathname)?.groups ?? {};
  if (!id) return null;
  return { id, forma: forma ?? null, tipo: forma ? (forma === 'movie' ? 'movie' : 'tv') : null };
};

/** "A Estrela de Belém, Filme (2017)" => nome sem o final, com o tipo e o ano que o site mostrou. */
const FINAL = /\s*[,.(|•·–-]\s*(filme|movie|s[ée]rie|series|miniss[ée]rie|programa|show|(?:19|20)\d\d)\)?[.\s]*$/i;
globalThis.lerRotulo = (rotulo) => {
  let nome = (rotulo ?? '').trim();
  let tipo = null;
  let ano = null;
  for (let achado; (achado = FINAL.exec(nome));) {
    const palavra = simplificar(achado[1]);
    if (/^\d+$/.test(palavra)) ano = Number(palavra);
    else tipo = palavra === 'filme' || palavra === 'movie' ? 'movie' : 'tv';
    nome = nome.slice(0, achado.index);
  }
  return { nome, tipo, ano };
};

/**
 * Escolhe entre os resultados [{ id, forma, tipo, rotulos }].
 * Só devolve um quando é o único com nome igual; ano e tipo eliminam os que não combinam.
 */
globalThis.escolherResultado = (resultados, { nomes, ano, tipo }) => {
  const alvos = new Set(nomes.map(simplificar).filter(Boolean));
  const iguais = new Map();
  for (const r of resultados) {
    for (const rotulo of r.rotulos) {
      const inteiro = alvos.has(simplificar(rotulo));
      const lido = lerRotulo(rotulo);
      if (!inteiro && !alvos.has(simplificar(lido.nome))) continue;
      const tipoLido = r.tipo ?? (inteiro ? null : lido.tipo);
      const anoLido = r.ano ?? (inteiro ? null : lido.ano);
      const item = iguais.get(r.id) ?? { ...r, contradiz: false };
      if ((tipoLido && tipoLido !== tipo) || (anoLido && ano && Math.abs(anoLido - ano) > 1)) item.contradiz = true;
      iguais.set(r.id, item);
    }
  }
  const servem = [...iguais.values()].filter((r) => !r.contradiz);
  if (servem.length === 1) return { resultado: servem[0] };
  return { motivo: servem.length ? 'varios' : 'nenhum' };
};

/**
 * O que o botão faz na página do título: 'retomar', 'assistir' ou null.
 * Depois do verbo só podem vir o nome do título, o tempo que falta ou o episódio. Assim ficam de fora
 * "Assistir trailer", "Assistir do início", "Assista com outro plano", "Alugar" e "Assinar".
 */
const VERBOS = {
  retomar: ['retomar', 'retome', 'continuar', 'continue', 'resume'],
  assistir: ['iniciar', 'inicie', 'assistir', 'assista', 'reproduzir', 'reproduza', 'play', 'watch', 'start'],
};
const COMPLEMENTO = /^(\d+|[tse]\d+|\d+(h|m|s|min)|\d+h\d+(m|min)?|agora|now|o|a|filme|movie|serie|series|assistindo|watching|h|m|s|min|mins|horas?|minutos?|minutes?|hours?|faltam?|restam?|restantes?|remaining|left|de|e|t|ep|episodio|episode|temporada|season)$/;
// "Retomar Filme, 1 hora 25 minutos para terminar", o nome que a HBO dá ao botão "Retome".
const TEMPO_QUE_FALTA = /(\d ?(?:h|m|min|mins|horas?|minutos?|hours?|minutes?)) (?:para (?:terminar|acabar|o fim)|to (?:finish|go)) $/;
globalThis.ehDeAssistir = (texto, nomes = []) => {
  let limpo = ` ${simplificar(texto)} `;
  for (const nome of nomes.map(simplificar).filter(Boolean)) limpo = limpo.replace(` ${nome} `, ' ');
  limpo = limpo.replace(TEMPO_QUE_FALTA, '$1 ');
  const [verbo, ...resto] = limpo.trim().split(' ');
  if (!resto.every((p) => COMPLEMENTO.test(p))) return null;
  return Object.keys(VERBOS).find((tipo) => VERBOS[tipo].includes(verbo)) ?? null;
};

/**
 * O botão principal entre [{ tipo, texto, topo }]: retomar ganha de começar.
 * Com nomes diferentes lado a lado, devolve null, porque não dá para saber.
 */
globalThis.escolherBotao = (botoes) => {
  const retomar = botoes.filter((b) => b.tipo === 'retomar');
  const [primeiro, ...outros] = (retomar.length ? retomar : botoes).toSorted((a, b) => a.topo - b.topo);
  if (!primeiro) return null;
  const claro = outros.every((o) => simplificar(o.texto) === simplificar(primeiro.texto) || o.topo - primeiro.topo > 40);
  return claro ? primeiro : null;
};
globalThis.ehDeBuscar = (texto) => /^(buscar?|pesquisar?|pesquisa|procurar|search)$/.test(simplificar(texto));
globalThis.pedePerfil = (texto) =>
  /^(quem esta assistindo|quem vai assistir|(escolha|selecione) (o |um |seu )?perfil|whos watching|(choose|select) (a |your )?profile)$/.test(simplificar(texto));
