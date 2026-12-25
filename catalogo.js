import { ErroHttp, STREAMINGS } from './comum.js';

const BASE = 'https://api.themoviedb.org/3/';
const HORA = 60 * 60 * 1000;
const MAX_CACHE = 2000;
const MAX_PAGINA = 500; // limite do próprio TMDB

// Nomes no TMDB. Os números são consultados na hora, porque podem mudar.
const NOMES_TMDB = {
  netflix: ['netflix', 'netflix standard with ads'],
  prime: ['amazon prime video', 'prime video', 'amazon prime video with ads'],
  hbo: ['hbo max', 'max'],
  disney: ['disney plus', 'disney+'],
  crunchyroll: ['crunchyroll'],
};

// Gêneros de séries que o TMDB não traduz.
const GENEROS = { "Action & Adventure": "Ação e aventura", "Sci-Fi & Fantasy": "Ficção e fantasia", "War & Politics": "Guerra e política", Kids: "Infantil", Soap: "Novela", News: "Notícias", Talk: "Entrevistas" };
const nomeDoGenero = (nome) => GENEROS[nome] ?? nome;

const servicoTmdb = (nome) =>
  Object.keys(NOMES_TMDB).find((id) => NOMES_TMDB[id].includes(nome.trim().toLowerCase())) ?? null;

// Temas que o TMDB guarda como palavra-chave. Os números são consultados pelo nome em inglês.
export const TEMAS = {
  natal: ['Natal', 'christmas'],
  fatos: ['Fatos reais', 'based on true story'],
  herois: ['Super-heróis', 'superhero'],
  tempo: ['Viagem no tempo', 'time travel'],
  espaco: ['Espaço', 'space'],
  zumbis: ['Zumbis', 'zombie'],
  vampiros: ['Vampiros', 'vampire'],
  livro: ['Baseado em livro', 'based on novel or book'],
  assalto: ['Assalto', 'heist'],
  investigacao: ['Assassino em série', 'serial killer'],
};
export const IDADES = ['L', '10', '12', '14', '16', '18'];
export const PAISES = ['BR', 'US', 'KR', 'JP', 'GB', 'ES', 'FR'];
const ORDENS = {
  populares: { movie: 'popularity.desc', tv: 'popularity.desc' },
  nota: { movie: 'vote_average.desc', tv: 'vote_average.desc' },
  novos: { movie: 'primary_release_date.desc', tv: 'first_air_date.desc' },
};

// Títulos cujas artes viram opções de foto de perfil.
const TITULOS_DE_AVATAR = [['movie', 324857], ['movie', 808], ['movie', 862], ['movie', 277834], ['movie', 12], ['tv', 66732],
  ['tv', 82856], ['tv', 37854], ['movie', 109445], ['tv', 1396], ['movie', 671], ['movie', 150540]];

const TIPOS_OFERTA = { flatrate: 'subscription', free: 'free', ads: 'free', rent: 'rent', buy: 'buy' };

const poster = (caminho) => (/^\/[\w-]+\.(jpg|png)$/.test(caminho ?? '') ? caminho : null);
const ano = (data) => (/^\d{4}/.exec(data ?? '') ?? [null])[0];

function resumir(item, tipo) {
  return {
    tipo,
    id: item.id,
    titulo: item.title || item.name || 'Sem título',
    ano: ano(item.release_date || item.first_air_date),
    poster: poster(item.poster_path),
    fundo: poster(item.backdrop_path),
    nota: item.vote_count >= 20 ? Math.round(item.vote_average * 10) / 10 : null,
  };
}

/**
 * Classificação indicativa do Brasil: 'L', '10'... '18', ou null. Autoclassificação ("A12", "AL") vale igual.
 * O TMDB pode ter mais de uma, de cinema e de streaming: vale a mais alta.
 */
function classificacao(dados) {
  const doBrasil = (lista) => (lista?.results ?? []).find((r) => r.iso_3166_1 === 'BR');
  const notas = [doBrasil(dados.content_ratings)?.rating, ...(doBrasil(dados.release_dates)?.release_dates ?? []).map((r) => r.certification)];
  return notas.map((n) => (n ?? '').toUpperCase().replace(/^A(?=.)/, '')).filter((n) => IDADES.includes(n))
    .sort((a, b) => IDADES.indexOf(b) - IDADES.indexOf(a))[0] ?? null;
}

/** Catálogo do TMDB. Roda no notebook e também no celular, no modo offline: nada aqui pode depender do Node. */
export function criarCatalogo({ buscar = fetch, chaves, agora = Date.now, assinados = async () => Object.keys(STREAMINGS) }) {
  const cache = new Map();

  async function consultar(caminho, parametros = {}) {
    const { TMDB_TOKEN } = await chaves();
    if (!TMDB_TOKEN) throw new ErroHttp(503, 'Falta a chave do catálogo. Preencha TMDB_TOKEN no arquivo .env do notebook e salve.');

    const url = new URL(caminho, BASE);
    url.search = new URLSearchParams({ language: 'pt-BR', ...parametros });
    const salvo = cache.get(url.href);
    if (salvo && salvo.ate > agora()) return salvo.dados;

    let resposta;
    let dados;
    try {
      resposta = await buscar(url, {
        headers: { Authorization: `Bearer ${TMDB_TOKEN}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (resposta.ok) dados = await resposta.json();
    } catch {
      throw new ErroHttp(502, 'O catálogo não respondeu. Confira a internet e tente de novo.');
    }
    if (resposta.status === 401) throw new ErroHttp(503, 'O TMDB recusou a chave. Em TMDB_TOKEN, use o Token de Leitura da API, que é o mais longo.');
    if (resposta.status === 404) throw new ErroHttp(404, 'Título não encontrado no catálogo.');
    if (resposta.status === 429) throw new ErroHttp(503, 'Muitas consultas seguidas ao catálogo. Espere um pouco.');
    if (!resposta.ok) throw new ErroHttp(502, `O catálogo está com problema (erro ${resposta.status}).`);

    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(url.href, { dados, ate: agora() + HORA });
    return dados;
  }

  async function idsDosStreamings(tipo, streaming) {
    const { results = [] } = await consultar(`watch/providers/${tipo}`, { watch_region: 'BR' });
    const nomes = (streaming ? [streaming] : await assinados()).flatMap((s) => NOMES_TMDB[s]);
    return results.filter((p) => nomes.includes(p.provider_name.trim().toLowerCase())).map((p) => p.provider_id);
  }

  async function idDoTema(tema) {
    const nome = TEMAS[tema][1];
    const { results = [] } = await consultar('search/keyword', { query: nome });
    const achado = results.find((r) => r.name.toLowerCase() === nome);
    if (!achado) throw new ErroHttp(502, 'Não encontrei esse tema no catálogo.');
    return achado.id;
  }

  /** Filtros do TMDB. Em séries, "idade" não existe lá. */
  async function montarFiltros(tipo, { generos, tema, idade, de, ate, nota, duracao, pais, ordem = 'populares' }) {
    const data = tipo === 'movie' ? 'primary_release_date' : 'first_air_date';
    const hoje = new Date(agora()).toISOString().slice(0, 10);
    return {
      sort_by: ORDENS[ordem][tipo],
      ...(generos?.length && { with_genres: generos.join(',') }),
      ...(tema && { with_keywords: await idDoTema(tema) }),
      ...(idade && tipo === 'movie' && { certification_country: 'BR', 'certification.lte': idade }),
      ...(de && { [`${data}.gte`]: `${de}-01-01` }),
      ...((ate || ordem === 'novos') && { [`${data}.lte`]: ate ? `${ate}-12-31` : hoje }),
      ...(nota && { 'vote_average.gte': nota }),
      ...((nota || ordem === 'nota') && { 'vote_count.gte': 200 }),
      ...(ordem === 'novos' && { 'vote_count.gte': 5 }),
      ...(duracao && { 'with_runtime.lte': duracao, 'with_runtime.gte': 1 }),
      ...(pais && { with_origin_country: pais }),
    };
  }

  async function titulo({ tipo, id }) {
    const dados = await consultar(`${tipo}/${id}`, { append_to_response: `watch/providers,credits,${tipo === 'movie' ? 'release_dates' : 'content_ratings'}` });
    const brasil = dados['watch/providers']?.results?.BR ?? {};
    const ondeAssistir = Object.entries(TIPOS_OFERTA)
      .flatMap(([chave, oferta]) => (brasil[chave] ?? []).map((p) => ({ nome: p.provider_name, oferta, servico: servicoTmdb(p.provider_name) })));
    const daCasa = await assinados();
    const incluidos = new Set(ondeAssistir.filter((o) => (o.oferta === 'subscription' || o.oferta === 'free') && daCasa.includes(o.servico)).map((o) => o.servico));
    return {
      ...resumir(dados, tipo),
      original: dados.original_title || dados.original_name || null,
      sinopse: dados.overview || '',
      generos: (dados.genres ?? []).map((g) => nomeDoGenero(g.name)),
      duracao: dados.runtime || null,
      classificacao: classificacao(dados),
      elenco: (dados.credits?.cast ?? []).slice(0, 12).map((p) => ({ nome: p.name, personagem: p.character || '', foto: poster(p.profile_path) })),
      reproduzir: Object.keys(STREAMINGS).filter((s) => incluidos.has(s)).map((s) => ({ id: s, nome: STREAMINGS[s] })),
      outros: ondeAssistir.filter((o) => !(o.servico && incluidos.has(o.servico) && ['subscription', 'free'].includes(o.oferta)))
        .map(({ nome, oferta }) => ({ nome, oferta })),
      temporadas: (dados.seasons ?? [])
        .filter((t) => t.episode_count > 0)
        .map((t) => ({ numero: t.season_number, nome: t.name })),
    };
  }

  /** Só o que está incluído nos streamings da casa. Um título com erro só fica de fora. */
  async function soDisponiveis(itens) {
    const detalhes = await Promise.all(itens.map((i) => titulo(i).catch(() => null)));
    return itens.filter((_, n) => detalhes[n]?.reproduzir.length);
  }

  async function ateAIdade(itens, idade) {
    const limite = IDADES.indexOf(idade);
    const detalhes = await Promise.all(itens.map((i) => titulo(i).catch(() => null)));
    return itens.filter((_, n) => detalhes[n]?.classificacao && IDADES.indexOf(detalhes[n].classificacao) <= limite);
  }

  async function parecidos({ tipo, id }) {
    const { results = [] } = await consultar(`${tipo}/${id}/recommendations`);
    return results.map((r) => resumir(r, r.media_type === 'tv' || r.media_type === 'movie' ? r.media_type : tipo));
  }

  return {
    titulo,

    /** { netflix: '/logo.jpg' }, dos logos que o TMDB fornece. */
    async logos() {
      const { results = [] } = await consultar('watch/providers/movie', { watch_region: 'BR' });
      const logos = {};
      for (const p of results) logos[servicoTmdb(p.provider_name)] ??= poster(p.logo_path);
      delete logos.null;
      return logos;
    },

    async generos(tipo) {
      return ((await consultar(`genre/${tipo}/list`)).genres ?? []).map(({ id, name }) => ({ id, nome: nomeDoGenero(name) }));
    },

    parecidos: async (alvo) => soDisponiveis((await parecidos(alvo)).slice(0, 18)),

    /**
     * Recomendações a partir do que a pessoa abriu ou salvou, da mais recente para a mais antiga.
     * Ganha quem aparece perto do topo em mais de uma delas.
     */
    async recomendar(sementes, evitar) {
      const pontos = new Map();
      const listas = await Promise.all(sementes.map((s) => parecidos(s).catch(() => [])));
      listas.forEach((lista, i) => lista.forEach((item, posicao) => {
        const chave = `${item.tipo}-${item.id}`;
        if (evitar.has(chave)) return;
        const peso = (sementes.length - i) / (posicao + 4);
        const antes = pontos.get(chave) ?? { item, total: 0, maior: 0 };
        antes.total += peso;
        if (peso > antes.maior) Object.assign(antes, { maior: peso, porque: { titulo: sementes[i].titulo, salvou: sementes[i].salvou } });
        pontos.set(chave, antes);
      }));
      const melhores = [...pontos.values()].sort((a, b) => b.total - a.total).slice(0, 30).map((p) => ({ ...p.item, porque: p.porque }));
      return soDisponiveis(melhores);
    },

    /** { "movie-1": ['hbo'] }, para mostrar o streaming nos resultados da busca. */
    async streamingsDe(alvos) {
      const detalhes = await Promise.all(alvos.map((a) => titulo(a).catch(() => null)));
      return Object.fromEntries(alvos.map((a, n) => [`${a.tipo}-${a.id}`, (detalhes[n]?.reproduzir ?? []).map((s) => s.id)]));
    },

    /** Imagens para foto de perfil: os personagens de um título e as artes dele sem texto. */
    async avatares(texto) {
      let alvos = TITULOS_DE_AVATAR;
      if (texto) {
        const { results } = await consultar('search/multi', { query: texto, include_adult: 'false' });
        alvos = results.filter((r) => r.media_type === 'movie' || r.media_type === 'tv').slice(0, 3).map((r) => [r.media_type, r.id]);
      }
      const porTitulo = await Promise.all(alvos.map(async ([tipo, id]) => {
        const elenco = tipo === 'tv' ? 'aggregate_credits' : 'credits';
        const d = await consultar(`${tipo}/${id}`, { append_to_response: `images,${elenco}`, include_image_language: 'null' }).catch(() => null);
        if (!d) return [];
        const nome = d.title || d.name;
        const artes = (d.images?.posters ?? []).slice(0, texto ? 9 : 1).map((p) => ({ imagem: poster(p.file_path), nome }));
        const animacao = (d.genres ?? []).some((g) => g.id === 16); // na animação, a foto seria do dublador
        const pessoas = animacao ? [] : (d[elenco]?.cast ?? []).slice(0, texto ? 9 : 1)
          .map((p) => ({ imagem: poster(p.profile_path), nome: p.character || p.roles?.[0]?.character || p.name }));
        return [...pessoas, ...artes];
      }));
      const vistas = new Set();
      return porTitulo.flat().filter((a) => a.imagem && !vistas.has(a.imagem) && vistas.add(a.imagem)).slice(0, 36);
    },

    async populares({ tipo, streaming, pagina, ...filtros }) {
      const ids = await idsDosStreamings(tipo, streaming);
      if (!ids.length) throw new ErroHttp(502, 'Não encontrei esse streaming no catálogo do Brasil.');
      const parametros = {
        ...await montarFiltros(tipo, filtros),
        region: 'BR',
        watch_region: 'BR',
        with_watch_monetization_types: 'flatrate',
        with_watch_providers: ids.join('|'),
      };
      // A idade é conferida título a título. Em séries o TMDB não filtra antes, e sobra pouco: junta três páginas por vez.
      const conferirIdade = Boolean(filtros.idade) && filtros.idade !== '18';
      const porVez = conferirIdade && tipo === 'tv' ? 3 : 1;
      const paginas = Array.from({ length: porVez }, (_, n) => (pagina - 1) * porVez + n + 1).filter((p) => p <= MAX_PAGINA);
      const [primeira, ...outras] = await Promise.all(paginas.map((p) => consultar(`discover/${tipo}`, { ...parametros, page: p })));
      const itens = [primeira, ...outras].flatMap((d) => d.results).map((item) => resumir(item, tipo));
      return {
        itens: conferirIdade ? await ateAIdade(itens, filtros.idade) : itens,
        temMais: paginas.at(-1) < Math.min(primeira.total_pages, MAX_PAGINA),
        total: conferirIdade ? null : primeira.total_results ?? null,
      };
    },

    async procurar({ texto, pagina }) {
      const dados = await consultar('search/multi', { query: texto, region: 'BR', include_adult: 'false', page: pagina });
      return {
        itens: dados.results
          .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
          .map((item) => resumir(item, item.media_type)),
        temMais: pagina < Math.min(dados.total_pages, MAX_PAGINA),
      };
    },

    async episodios({ id, temporada }) {
      const caminho = `tv/${id}/season/${temporada}`;
      const [dados, ingles] = await Promise.all([consultar(caminho), consultar(caminho, { language: 'en-US' })]);
      const titulos = new Map((ingles.episodes ?? []).map((e) => [e.episode_number, e.name]));
      return (dados.episodes ?? []).map((e) => ({
        numero: e.episode_number,
        nome: e.name || `Episódio ${e.episode_number}`,
        imagem: poster(e.still_path),
        duracao: e.runtime || null,
        tituloIngles: titulos.get(e.episode_number) ?? '', // para conferir com a fonte de links
      }));
    },
  };
}
