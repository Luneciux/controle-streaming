import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerChaves } from './chaves.js';
import { ErroHttp, STREAMINGS, validarLink } from './comum.js';

const BASE = 'https://api.movieofthenight.com/v4/shows/';
const DIA = 24 * 60 * 60 * 1000;
const VALIDADE = { movie: 30 * DIA, tv: 7 * DIA }; // séries ganham episódios
const IDADE_PARA_ATUALIZAR = 7 * DIA;
const VERSAO = 2; // muda quando o formato salvo muda
export const PLANO_MENSAL = 1000;
export const LIMITE_MENSAL = 950; // para antes do fim do plano

/** O primeiro dos links que a validação aceita. */
function escolherLink(servico, ...links) {
  for (const link of links) {
    if (!link) continue;
    try {
      return validarLink(link);
    } catch {
      // Só o domínio vai para o registro, para sabermos se falta algum oficial.
      console.warn(`Link recusado de ${servico}: ${URL.canParse(link) ? new URL(link).hostname : 'inválido'}`);
    }
  }
  return null;
}

/**
 * O link de vídeo do Prime (app.primevideo.com/detail?gti=X&action=play)
 * redireciona e perde o "play". Este formato mantém o autoplay.
 */
function linkDeVideo(link) {
  if (!link || !URL.canParse(link)) return link;
  const url = new URL(link);
  const gti = url.searchParams.get('gti');
  if (url.hostname !== 'app.primevideo.com' || url.searchParams.get('action') !== 'play' || !/^[\w.-]+$/.test(gti ?? '')) return link;
  return `https://www.primevideo.com/detail/${gti}?autoplay=1`;
}

function resumirOpcoes(mapa) {
  const vistos = new Set();
  const lista = [];
  for (const opcao of mapa?.br ?? []) {
    const incluido = opcao.type === 'subscription' || opcao.type === 'free';
    const toca = incluido && Object.hasOwn(STREAMINGS, opcao.service.id);
    const item = {
      servico: opcao.service.id,
      nome: opcao.service.name,
      oferta: opcao.type,
      canal: opcao.addon?.name ?? null,
      link: toca ? escolherLink(opcao.service.id, linkDeVideo(opcao.videoLink), opcao.link) : null, // toca direto, se houver vídeo
      pagina: toca ? escolherLink(opcao.service.id, opcao.link) : null, // página do título
    };
    // A mesma oferta se repete por qualidade de imagem (HD, 4K).
    const chave = [item.servico, item.oferta, item.canal, Boolean(item.link)].join('|');
    if (!vistos.has(chave)) {
      vistos.add(chave);
      lista.push(item);
    }
  }
  return lista;
}

function resumirResposta(dados) {
  return {
    opcoes: resumirOpcoes(dados.streamingOptions),
    // A API não numera as temporadas: o número vem do título ("Season 2") ou da posição.
    temporadas: (dados.seasons ?? []).map((t, i) => ({
      numero: Number(/^Season (\d+)$/i.exec(t.title ?? '')?.[1] ?? i + 1),
      episodios: (t.episodes ?? []).map((e) => ({ titulo: e.title ?? '', opcoes: resumirOpcoes(e.streamingOptions) })),
    })),
  };
}

const VAZIO = { opcoes: [], temporadas: [] };

/** Links de reprodução da Streaming Availability API, com cache em disco e limite mensal. */
export function criarDisponibilidade({
  buscar = fetch,
  chaves = lerChaves,
  agora = Date.now,
  pasta = fileURLToPath(new URL('./dados/', import.meta.url)),
} = {}) {
  const emAndamento = new Map();
  const arquivoUso = path.join(pasta, 'uso-motn.json');
  let fila = Promise.resolve();

  const arquivoDe = (tipo, id) => path.join(pasta, `${tipo}-${id}.json`);

  async function lerJson(arquivo) {
    try {
      return JSON.parse(await readFile(arquivo, 'utf8'));
    } catch (erro) {
      if (erro.code === 'ENOENT') return null;
      throw erro;
    }
  }

  async function gravarJson(arquivo, dados) {
    await mkdir(pasta, { recursive: true });
    await writeFile(`${arquivo}.tmp`, JSON.stringify(dados));
    await rename(`${arquivo}.tmp`, arquivo);
  }

  const mesAtual = () => new Date(agora()).toISOString().slice(0, 7);

  /** Consultas gastas neste mês. */
  async function uso() {
    const salvo = await lerJson(arquivoUso);
    return salvo?.mes === mesAtual() ? salvo.consultas : 0;
  }

  /** Conta antes de consultar, um pedido por vez, para nunca passar do limite. */
  function contarConsulta() {
    const vez = fila.then(async () => {
      const consultas = await uso();
      if (consultas >= LIMITE_MENSAL) {
        throw new ErroHttp(503, 'O limite de consultas de links deste mês acabou. Volta no mês que vem.');
      }
      await gravarJson(arquivoUso, { mes: mesAtual(), consultas: consultas + 1 });
    });
    fila = vez.catch(() => {});
    return vez;
  }

  /** Um arquivo de cache estragado ou de formato antigo vale como ausente. */
  const lerSalvo = async (tipo, id) => {
    const arquivo = await lerJson(arquivoDe(tipo, id)).catch(() => null);
    return arquivo?.versao === VERSAO ? arquivo : null;
  };

  async function consultar(tipo, id) {
    const { MOTN_KEY } = await chaves();
    if (!MOTN_KEY) throw new ErroHttp(503, 'Falta a chave dos links. Preencha MOTN_KEY no arquivo .env do notebook e salve.');
    await contarConsulta();

    let resposta;
    let dados;
    try {
      resposta = await buscar(new URL(`${tipo}/${id}?country=br&series_granularity=episode`, BASE), {
        headers: { 'X-API-Key': MOTN_KEY, Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (resposta.ok) dados = resumirResposta(await resposta.json());
    } catch {
      throw new ErroHttp(502, 'O serviço de links não respondeu.');
    }
    if (resposta.status === 401 || resposta.status === 403) throw new ErroHttp(503, 'O serviço de links recusou a chave. Confira MOTN_KEY no arquivo .env.');
    if (resposta.status === 429) throw new ErroHttp(503, 'O serviço de links atingiu o limite de consultas. Tente mais tarde.');
    if (resposta.status === 404) dados = VAZIO; // título desconhecido: guarda, para não gastar de novo
    else if (!resposta.ok) throw new ErroHttp(502, `O serviço de links está com problema (erro ${resposta.status}).`);

    await gravarJson(arquivoDe(tipo, id), { versao: VERSAO, salvoEm: agora(), dados });
    return dados;
  }

  const vale = (tipo, arquivo) => arquivo !== null && agora() - arquivo.salvoEm < VALIDADE[tipo];

  /** Junta pedidos simultâneos do mesmo título. */
  function juntar(chave, fazer) {
    if (!emAndamento.has(chave)) emAndamento.set(chave, fazer().finally(() => emAndamento.delete(chave)));
    return emAndamento.get(chave);
  }

  /** Pode gastar uma consulta: use só quando a pessoa pede para reproduzir. */
  const obter = (tipo, id) => juntar(`${tipo}-${id}`, async () => {
    const arquivo = await lerSalvo(tipo, id);
    if (vale(tipo, arquivo)) return arquivo.dados;
    try {
      return await consultar(tipo, id);
    } catch (erro) {
      if (arquivo) return arquivo.dados; // link vencido ainda é melhor que nenhum
      throw erro;
    }
  });

  /** Nunca gasta consulta. Devolve null se não há resposta salva dentro da validade. */
  async function salvo(tipo, id) {
    const arquivo = await lerSalvo(tipo, id);
    if (!vale(tipo, arquivo)) return null;
    return { dados: arquivo.dados, podeAtualizar: agora() - arquivo.salvoEm > IDADE_PARA_ATUALIZAR };
  }

  /** Gasta uma consulta para renovar uma resposta antiga, a pedido da pessoa. */
  const atualizar = (tipo, id) => juntar(`${tipo}-${id}`, async () => {
    if (!(await salvo(tipo, id))?.podeAtualizar) throw new ErroHttp(409, 'O link deste título já é recente.');
    return consultar(tipo, id);
  });

  return { obter, salvo, atualizar, uso };
}

/** Deixa comparáveis títulos como "Obedience - 2" e "Obedience -II-". */
function normalizar(titulo) {
  const romanos = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
  return titulo.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replaceAll('&', ' and ')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((p) => romanos[p] ?? p).join(' ');
}

function mesmoTitulo(a, b) {
  const [x, y] = [normalizar(a), normalizar(b)];
  if (!x || !y) return false;
  // O TMDB às vezes corta o título com reticências, para esconder spoiler.
  const cortado = (inteiro, texto, original) => /(\.{3}|…)$/.test(original.trim()) && texto.length >= 8 && inteiro.startsWith(texto);
  return x === y || cortado(x, y, b) || cortado(y, x, a);
}

/**
 * Acha o episódio do TMDB na outra fonte. Só aceita com o título conferido:
 * primeiro na mesma posição, depois em qualquer lugar da série se for único.
 */
function acharEpisodio(temporadas, { temporada, numero, tituloIngles }) {
  const naPosicao = temporadas.find((t) => t.numero === temporada)?.episodios[numero - 1];
  if (naPosicao && mesmoTitulo(naPosicao.titulo, tituloIngles)) return naPosicao;
  const alvo = normalizar(tituloIngles);
  if (!alvo || /^episode \d+$/.test(alvo)) return null;
  const iguais = temporadas.flatMap((t) => t.episodios).filter((e) => normalizar(e.titulo) === alvo);
  return iguais.length === 1 ? iguais[0] : null;
}

/** { servico: valor do campo } para os streamings que tocam o título. */
function porServico(opcoes, campo) {
  const saida = {};
  for (const opcao of opcoes) if (opcao[campo]) saida[opcao.servico] ??= opcao[campo];
  return saida;
}

/**
 * Links de um filme, série ou episódio: { servico: { link, proprio } }.
 * proprio = false quando não há link certo do episódio: aí vale a página da
 * série, e não o vídeo dela, que tocaria outro episódio.
 */
export function linksPara(dados, episodio) {
  const achado = episodio && acharEpisodio(dados.temporadas, episodio);
  const proprios = porServico(episodio ? achado?.opcoes ?? [] : dados.opcoes, 'link');
  const reserva = episodio ? porServico(dados.opcoes, 'pagina') : {};
  const saida = {};
  for (const servico of Object.keys(STREAMINGS)) {
    const link = proprios[servico] ?? reserva[servico];
    if (link) saida[servico] = { link, proprio: servico in proprios };
  }
  return saida;
}
