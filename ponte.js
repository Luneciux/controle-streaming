import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarAchados, montarLink } from './achados.js';
import { ErroHttp } from './comum.js';

/** Vem da "key" de extensao/manifest.json. Sites não conseguem imitar esta origem. */
export const ORIGEM_EXTENSAO = 'chrome-extension://poniconflohkankdemnllagccdedilpa';

const VERSAO_EXTENSAO = JSON.parse(readFileSync(new URL('./extensao/manifest.json', import.meta.url), 'utf8')).version;
const DOMINIOS = { netflix: 'netflix.com', prime: 'primevideo.com', hbo: 'hbomax.com', disney: 'disneyplus.com' };
const VALIDADE_DO_ESTADO = 6000;
const PRAZO_DA_BUSCA = 60_000;
const ESPERA_DA_PESSOA = 130_000; // entrar na conta ou escolher o perfil
const PRAZO_DA_EXTENSAO = 15_000; // sem sinal dela, o celular avisa
const MAX_PAGINAS = 12; // a aba pode recarregar, mas não para sempre
const FINAIS = ['varios', 'nenhum', 'sem-campo', 'parou', 'sem-play'];
const PRAZO_DO_PLAY = 90_000; // inclui carregar a página e escolher o perfil

/** Conversa com a extensão do Chrome: estado do vídeo e play de quem abriu pausado. */
export function criarPonte({
  controle,
  achados = criarAchados(),
  agora = Date.now,
  arquivo = fileURLToPath(new URL('./dados/opcoes.json', import.meta.url)),
  arquivoDiagnostico = path.join(path.dirname(arquivo), 'diagnostico-busca.json'),
} = {}) {
  let estado = null;
  let abertura = null; // o vídeo que o app acabou de abrir
  let busca = null; // o pedido de Procurar em andamento ou o último
  let versao = null; // da extensão que falou com este programa desde que ele iniciou
  let conectada = false; // a extensão já falou com este programa desde que ele iniciou
  let opcoes = null;

  async function lerOpcoes() {
    opcoes ??= { pular: true, ...await readFile(arquivo, 'utf8').then(JSON.parse).catch(() => ({})) };
    return opcoes;
  }

  function servicoValido(servico) {
    if (typeof servico !== 'string' || !Object.hasOwn(DOMINIOS, servico)) throw new ErroHttp(400, 'Streaming desconhecido.');
    return servico;
  }

  const segundos = (valor) => {
    if (!Number.isInteger(valor) || valor < 0 || valor > 1_000_000) throw new ErroHttp(400, 'Tempo inválido.');
    return valor;
  };

  const esperaPlay = (servico) => abertura?.servico === servico && agora() < abertura.quando + PRAZO_DO_PLAY;

  function comecarBusca(dados) {
    busca = { situacao: 'procurando', quando: agora(), ate: agora() + PRAZO_DA_BUSCA, aba: null, paginas: 0, passos: [], ...dados };
    abertura = null;
    estado = null;
  }

  const buscaViva = () => ['procurando', 'login'].includes(busca?.situacao) && agora() < busca.ate;

  /** Guarda as etapas da última busca, para saber onde parou. Fica só neste notebook. */
  async function anotar({ servico, passos }, { evento, motivo, sinal, onde, detalhe }) {
    const curto = (valor, max) => (typeof valor === 'string' ? valor.slice(0, max) : undefined);
    passos.push({ em: new Date(agora()).toISOString(), evento, motivo: curto(motivo, 20), sinal: curto(sinal, 20), onde: curto(onde, 200), detalhe: curto(detalhe, 4000) });
    await mkdir(path.dirname(arquivoDiagnostico), { recursive: true });
    await writeFile(arquivoDiagnostico, JSON.stringify({ servico, versao, passos: passos.slice(-40) }, null, 2));
  }

  function voltarAProcurar() {
    Object.assign(busca, { situacao: 'procurando', motivo: null, ate: agora() + PRAZO_DA_BUSCA });
  }

  /** Para o celular dizer em que ponto parou. */
  function ultimoPasso({ passos }) {
    const { evento, sinal, onde } = passos.at(-1) ?? {};
    return evento ? [evento, sinal, onde].filter(Boolean).join(', ') : null;
  }

  /** O que o celular mostra sobre a busca. */
  function situacaoDaBusca() {
    if (!busca) return null;
    let { situacao } = busca;
    if (situacao === 'procurando' && (agora() >= busca.ate || (busca.aba === null && agora() - busca.quando >= PRAZO_DA_EXTENSAO))) situacao = 'sem-resposta';
    if (situacao === 'login' && agora() >= busca.ate) situacao = 'cansou';
    if (situacao === 'procurando' && busca.etapa === 'play') situacao = 'abrindo';
    return { tipo: busca.tipo, id: busca.id, servico: busca.servico, situacao, motivo: busca.motivo ?? null, passo: ultimoPasso(busca), achado: busca.achado ?? false };
  }

  return {
    chave: randomBytes(16).toString('hex'), // só na memória

    estaConectada: () => conectada,

    parear(recebida) {
      conectada = true;
      versao = typeof recebida === 'string' ? recebida.slice(0, 20) : null;
      return { chave: this.chave };
    },

    marcarAbertura(link) {
      const { hostname } = new URL(link);
      const servico = Object.keys(DOMINIOS).find((id) => hostname === DOMINIOS[id] || hostname.endsWith(`.${DOMINIOS[id]}`));
      abertura = servico ? { servico, quando: agora() } : null;
      estado = null;
      busca = null;
    },

    /** Pede à extensão que ache o título na busca do streaming que o app está abrindo. */
    procurar({ tipo, id, servico, nomes, ano, digitar }) {
      comecarBusca({ etapa: 'procurar', tipo, id, servico, nomes, ano, digitar });
    },

    /** Página de um filme já achado: falta só apertar o botão de assistir. */
    assistirNaPagina({ tipo, id, servico, alvo, nomes }) {
      comecarBusca({ etapa: 'play', tipo, id, servico, alvo, nomes, achado: true });
    },

    /** Conversa da extensão durante a busca. Só responde à aba que o pedido abriu. */
    async receberBusca(pedido) {
      const { servico, evento, idade, aba, href, motivo } = pedido;
      servicoValido(servico);
      if (!Number.isInteger(aba) || !Number.isFinite(idade)) throw new ErroHttp(400, 'Pedido inválido.');
      if (!buscaViva() || busca.servico !== servico) return null;
      if (evento === 'chegou') {
        const nova = idade <= agora() - busca.quando + 500;
        if (!nova || (busca.aba !== null && busca.aba !== aba) || busca.paginas >= MAX_PAGINAS) return null;
        busca.aba = aba;
        busca.paginas += 1;
        voltarAProcurar();
        await anotar(busca, pedido);
        const { etapa, nomes, ano, tipo, digitar, alvo } = busca;
        return etapa === 'play' ? { etapa, alvo, nomes } : { etapa, nomes, ano, tipo, digitar };
      }
      if (busca.aba !== aba) return null;
      if (![...FINAIS, 'achou', 'tocou', 'login', 'voltou', 'digitou'].includes(evento)) throw new ErroHttp(400, 'Pedido inválido.');
      await anotar(busca, pedido);
      if (evento === 'digitou') return { ok: true };
      if (evento === 'voltou') {
        voltarAProcurar();
        return { ok: true };
      }
      if (evento === 'login') {
        Object.assign(busca, { situacao: 'login', motivo: motivo === 'perfil' ? 'perfil' : 'entrada', ate: agora() + ESPERA_DA_PESSOA });
        return { ok: true };
      }
      if (evento === 'achou' && busca.etapa === 'procurar') {
        const atual = busca;
        const achado = montarLink(servico, href, atual.tipo);
        await achados.guardar(atual.tipo, atual.id, servico, achado);
        if (busca !== atual) return null; // pediram outra coisa enquanto isso
        atual.achado = true;
        atual.quando = agora();
        atual.ate = agora() + PRAZO_DA_BUSCA;
        if (achado.alvo) Object.assign(atual, { etapa: 'play', alvo: achado.alvo, paginas: 0 });
        else {
          atual.situacao = 'abriu';
          if (atual.tipo === 'movie') abertura = { servico, quando: agora() };
        }
        return { abrir: achado.link };
      }
      if (evento === 'tocou' && busca.etapa === 'play') {
        busca.situacao = 'abriu';
        abertura = { servico, quando: busca.quando }; // o vídeo toca na mesma página
        return { ok: true };
      }
      if (!FINAIS.includes(evento)) throw new ErroHttp(400, 'Pedido inválido.');
      busca.situacao = evento;
      return { ok: true };
    },

    async esquecer(tipo, id, servico) {
      await achados.esquecer(tipo, id, servico);
      if (busca?.tipo === tipo && busca.id === id && busca.servico === servico) busca = null;
    },

    async receber({ servico, tocando, tempo, duracao, idade }) {
      servicoValido(servico);
      if (typeof tocando !== 'boolean') throw new ErroHttp(400, 'Estado inválido.');
      estado = { servico, tocando, tempo: segundos(tempo), duracao: duracao === null ? null : segundos(duracao), quando: agora() };
      // Só vale para a página que o app abriu, e não para uma aba que já estava lá.
      const paginaNova = Number.isFinite(idade) && abertura && idade <= agora() - abertura.quando + 500;
      if (tocando && paginaNova && esperaPlay(servico)) abertura = null;
      return { pular: (await lerOpcoes()).pular, play: Boolean(paginaNova && !tocando && esperaPlay(servico)) };
    },

    /** Uma tecla por vídeo aberto, e só se ele continua pausado. */
    async darPlay({ servico }) {
      const pausado = estado?.servico === servico && !estado.tocando && agora() - estado.quando < VALIDADE_DO_ESTADO;
      if (!esperaPlay(servicoValido(servico)) || !pausado) throw new ErroHttp(409, 'Não é um vídeo que o app acabou de abrir.');
      abertura = null;
      await controle.executar('playaberto');
      return { ok: true };
    },

    /** Sem notícias recentes, estado = null e o celular volta ao modo sem estado. */
    async paraCelular() {
      const vale = estado && agora() - estado.quando < VALIDADE_DO_ESTADO;
      return {
        pular: (await lerOpcoes()).pular,
        extensao: conectada,
        extensaoAntiga: conectada && versao !== VERSAO_EXTENSAO,
        busca: situacaoDaBusca(),
        estado: vale ? { tocando: estado.tocando, tempo: estado.tempo, duracao: estado.duracao } : null,
      };
    },

    async definirPular(ligado) {
      if (typeof ligado !== 'boolean') throw new ErroHttp(400, 'Valor inválido.');
      opcoes = { ...await lerOpcoes(), pular: ligado };
      await mkdir(path.dirname(arquivo), { recursive: true });
      await writeFile(arquivo, JSON.stringify(opcoes));
      return { ok: true };
    },
  };
}
