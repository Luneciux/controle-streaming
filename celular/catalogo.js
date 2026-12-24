import { $, STREAMINGS, abrirJanela, botao, criar, icone, nomeDoTipo, pedir, plural } from './base.js';
import { cartao, salvarEmLista } from './listas.js';
import { casa, streamingsDaCasa } from './perfis.js';
import { imagemDeFundo, linhaDeDados } from './titulo.js';

/* ---------- Fileiras ---------- */

/** Só pede ao notebook quando a fileira chega perto da tela. */
const vigia = new IntersectionObserver((entradas) => {
  for (const { isIntersecting, target } of entradas) {
    if (!isIntersecting) continue;
    vigia.unobserve(target);
    target.carregar();
  }
}, { rootMargin: '500px' });

function fileira(nome, buscar, legenda) {
  const fila = criar('div', { classe: 'fila' }, ...Array.from({ length: 6 }, () => criar('div', { classe: 'cartao' }, criar('div', { classe: 'poster espera' }))));
  const area = criar('section', { classe: 'fileira' }, criar('h2', { texto: nome }), fila);
  const mostrar = (itens) => (itens.length ? fila.replaceChildren(...itens.map((i) => cartao(i, legenda?.(i)))) : area.remove());
  if (Array.isArray(buscar)) mostrar(buscar);
  else {
    area.carregar = () => buscar().then(mostrar, () => area.remove());
    vigia.observe(area);
  }
  return area;
}

const populares = (filtros) => pedir(`populares?${new URLSearchParams(filtros)}`).then((r) => r.itens);
const motivo = ({ porque }) => porque && `Porque você ${porque.salvou ? 'salvou' : 'abriu'} ${porque.titulo}`;

/* ---------- Início ---------- */

async function mostrarDestaque(area, item) {
  const titulo = await pedir(`titulo/${item.tipo}/${item.id}`);
  area.replaceChildren(imagemDeFundo(titulo), criar('div', { classe: 'chamada' },
    criar('h1', { texto: titulo.titulo }), linhaDeDados(titulo), criar('p', { classe: 'curta', texto: titulo.sinopse }),
    criar('div', { classe: 'acoes' },
      criar('a', { classe: 'botao principal', href: `#/${item.tipo}/${item.id}` }, icone('play'), criar('span', { texto: 'Assistir' })),
      botao('Lista', () => salvarEmLista(titulo), { simbolo: 'mais', rotulo: 'Adicionar à lista' }))));
}

export async function telaInicio(area) {
  const destaque = criar('div', { classe: 'destaque' }, criar('div', { classe: 'fundo' }));
  const pessoal = criar('div');
  const generos = { 28: 'Ação', 35: 'Comédia', 16: 'Animação', 53: 'Suspense', 878: 'Ficção científica', 10749: 'Romance' };
  const emAlta = populares({ tipo: 'movie' });
  area.replaceChildren(destaque, pessoal,
    fileira('Filmes em alta', () => emAlta),
    fileira('Séries em alta', () => populares({ tipo: 'tv' })),
    ...streamingsDaCasa()
      .map(([id, nome]) => fileira(`Em alta: ${nome}`, () => populares({ tipo: 'movie', streaming: id }))),
    ...Object.entries(generos).map(([id, nome]) => fileira(nome, () => populares({ tipo: 'movie', generos: id }))));

  let { continuar, praVoce, juntos } = { continuar: [], praVoce: [], juntos: [] };
  if (casa.eu) ({ continuar, praVoce, juntos } = await pedir(`inicio?perfil=${casa.eu.id}`));
  pessoal.replaceChildren(
    ...(continuar.length ? [fileira('Continue de onde parou', continuar, (i) => (i.episodio ? `T${i.temporada}, ep. ${i.episodio}` : STREAMINGS[i.servico]))] : []),
    ...(praVoce.length ? [fileira(`Para ${casa.eu.nome}`, praVoce, motivo)]
      : casa.eu ? [fileira('Bem avaliados', () => populares({ tipo: 'movie', ordem: 'nota' }))] : []),
    ...(juntos.length ? [fileira('Para ver juntos', juntos)] : []));
  // Um título diferente a cada dia, entre os primeiros.
  const candidatos = (praVoce.length ? praVoce : await emAlta).filter((i) => i.fundo).slice(0, 7);
  if (candidatos.length) await mostrarDestaque(destaque, candidatos[new Date().getDate() % candidatos.length]);
}

/* ---------- Buscar ---------- */

const PADRAO = { tipo: 'movie', streaming: '', generos: [], tema: '', idade: '', pais: '', de: '', ate: '', duracao: '', nota: '', ordem: 'populares' };
let filtro = structuredClone(PADRAO);
let texto = '';
let explorando = false; // com algum filtro, ou depois de "Ver tudo"
let pagina = 0;
let vez = 0; // descarta respostas de uma busca que já mudou
const vistos = new Set();
const listasDeFiltro = {}; // gêneros e temas, por tipo

const IDADES = { L: 'Livre', 10: 'Até 10 anos', 12: 'Até 12 anos', 14: 'Até 14 anos', 16: 'Até 16 anos' };
const PAISES = { BR: 'Brasil', US: 'Estados Unidos', KR: 'Coreia do Sul', JP: 'Japão', GB: 'Reino Unido', ES: 'Espanha', FR: 'França' };
const DURACOES = { 90: 'Até 1 h 30', 120: 'Até 2 h', 150: 'Até 2 h 30' };
const EPISODIOS = { 30: 'Episódios de até 30 min', 60: 'Episódios de até 1 h' };
const NOTAS = { 6: 'Nota 6 ou mais', 7: 'Nota 7 ou mais', 8: 'Nota 8 ou mais' };
const ORDENS = { populares: 'Mais populares', nota: 'Melhor nota', novos: 'Mais novos' };
const anoAtual = new Date().getFullYear();
const EPOCAS = {
  [`${anoAtual - 1}-`]: 'Lançamentos', '2020-': 'De 2020 em diante', '2010-2019': 'Anos 2010', '2000-2009': 'Anos 2000', '1990-1999': 'Anos 90', '1980-1989': 'Anos 80', '-1979': 'Até 1979',
};

async function opcoesDe(tipo) {
  listasDeFiltro[tipo] ??= await pedir(`filtros?tipo=${tipo}`);
  return listasDeFiltro[tipo];
}

/** Os filtros ligados: [nome, como desligar]. */
function ativos() {
  const opcoes = listasDeFiltro[filtro.tipo] ?? { generos: [], temas: [] };
  const limpar = (campo) => () => { filtro[campo] = PADRAO[campo]; };
  const epoca = `${filtro.de}-${filtro.ate}`;
  return [
    ...filtro.generos.map((g) => [opcoes.generos.find((o) => o.id === g)?.nome ?? 'Gênero', () => { filtro.generos = filtro.generos.filter((x) => x !== g); }]),
    filtro.streaming && [STREAMINGS[filtro.streaming], limpar('streaming')],
    filtro.tema && [opcoes.temas.find((t) => t.id === filtro.tema)?.nome ?? 'Tema', limpar('tema')],
    filtro.idade && [IDADES[filtro.idade], limpar('idade')],
    epoca !== '-' && [EPOCAS[epoca], () => { filtro.de = ''; filtro.ate = ''; }],
    filtro.duracao && [(filtro.tipo === 'movie' ? DURACOES : EPISODIOS)[filtro.duracao], limpar('duracao')],
    filtro.nota && [NOTAS[filtro.nota], limpar('nota')],
    filtro.pais && [PAISES[filtro.pais], limpar('pais')],
    filtro.ordem !== 'populares' && [ORDENS[filtro.ordem], limpar('ordem')],
  ].filter(Boolean);
}

async function carregar(recomecar) {
  const minha = ++vez;
  if (recomecar) {
    pagina = 0;
    vistos.clear();
    $('grade').replaceChildren(...Array.from({ length: 9 }, () => criar('div', { classe: 'cartao' }, criar('div', { classe: 'poster espera' }))));
  }
  $('mais').hidden = true;
  $('aviso').className = '';
  $('aviso').textContent = '';
  const limpos = Object.entries(filtro).filter(([, v]) => v !== '' && v.length !== 0);
  try {
    let resposta;
    do { // um filtro de idade pode deixar páginas inteiras vazias
      resposta = await pedir(texto ? `busca?${new URLSearchParams({ q: texto, pagina: pagina + 1 })}` : `populares?${new URLSearchParams([...limpos, ['pagina', pagina + 1]])}`);
      if (minha !== vez) return;
      pagina += 1;
    } while (!resposta.itens.length && resposta.temMais && pagina < 6);
    if (recomecar) $('grade').replaceChildren();
    const novos = resposta.itens.filter((i) => !vistos.has(`${i.tipo}-${i.id}`) && vistos.add(`${i.tipo}-${i.id}`));
    const cartoes = novos.map((i) => cartao(i, [texto && nomeDoTipo(i.tipo), i.ano].filter(Boolean).join(', ')));
    $('grade').append(...cartoes);
    $('mais').hidden = !resposta.temMais;
    $('mais').textContent = 'Carregar mais';
    $('aviso').textContent = !vistos.size ? 'Nada encontrado.' : resposta.total ? plural(resposta.total, 'resultado', 'resultados') : '';
    if (texto && novos.length) mostrarStreamings(novos, cartoes);
  } catch (erro) {
    if (minha !== vez) return;
    if (recomecar) $('grade').replaceChildren();
    $('aviso').className = 'erro';
    $('aviso').textContent = erro.message;
    $('mais').hidden = false;
    $('mais').textContent = 'Tentar de novo';
  }
}

/** Chega depois dos pôsteres, para a busca aparecer na hora. */
async function mostrarStreamings(itens, cartoes) {
  try {
    const onde = await pedir(`streamings?titulos=${itens.map((i) => `${i.tipo}-${i.id}`).join(',')}`);
    itens.forEach((i, n) => {
      const nomes = (onde[`${i.tipo}-${i.id}`] ?? []).map((s) => STREAMINGS[s]);
      cartoes[n].firstElementChild.append(criar('small', { classe: nomes.length ? 'onde' : '', texto: nomes.join(', ') || 'Fora dos seus streamings' }));
    });
  } catch { /* só um complemento */ }
}

function ficha(nome, ligado, aoTocar) {
  const b = botao(nome, aoTocar);
  b.setAttribute('aria-pressed', String(ligado));
  return b;
}

function abrirFiltros() {
  const corpo = criar('div');
  const grupo = (nome, opcoes, campo) => criar('fieldset', {}, criar('legend', { texto: nome }), criar('div', { classe: 'fichas' },
    ...opcoes.map(([valor, rotulo]) => {
      const atual = campo === 'epoca' ? `${filtro.de}-${filtro.ate}` : filtro[campo];
      const ligado = Array.isArray(atual) ? atual.includes(valor) : atual === valor;
      return ficha(rotulo, ligado, () => {
        if (campo === 'epoca') [filtro.de, filtro.ate] = ligado ? ['', ''] : valor.split('-');
        else if (campo === 'generos') filtro.generos = ligado ? filtro.generos.filter((g) => g !== valor) : [...filtro.generos, valor].slice(-5);
        else if (campo === 'tipo') { // gêneros e duração mudam de sentido
          filtro = { ...filtro, tipo: valor, generos: [], duracao: '' };
          return desenhar();
        } else filtro[campo] = ligado ? PADRAO[campo] : valor;
        desenhar();
      });
    })));
  async function desenhar() {
    const { generos, temas } = await opcoesDe(filtro.tipo).catch(() => ({ generos: [], temas: [] }));
    corpo.replaceChildren(
      grupo('Tipo', [['movie', 'Filmes'], ['tv', 'Séries']], 'tipo'),
      grupo('Ordem', Object.entries(ORDENS), 'ordem'),
      grupo('Idade', Object.entries(IDADES).sort(([a], [b]) => (a === 'L' ? -1 : b === 'L' ? 1 : a - b)), 'idade'),
      grupo('Gênero', generos.map((g) => [g.id, g.nome]), 'generos'),
      grupo('Tema', temas.map((t) => [t.id, t.nome]), 'tema'),
      grupo('Streaming', streamingsDaCasa(), 'streaming'),
      grupo('Época', Object.entries(EPOCAS), 'epoca'),
      grupo('Duração', Object.entries(filtro.tipo === 'movie' ? DURACOES : EPISODIOS), 'duracao'),
      grupo('Nota', Object.entries(NOTAS), 'nota'),
      grupo('País', Object.entries(PAISES), 'pais'));
  }
  desenhar();
  const { janela, fechar } = abrirJanela('Filtros', corpo, criar('div', { classe: 'pe-janela' },
    botao('Limpar', () => { filtro = { ...structuredClone(PADRAO), tipo: filtro.tipo }; desenhar(); }), botao('Ver resultados', () => fechar(), { classe: 'principal' })));
  janela.addEventListener('close', () => aplicar());
}

function aplicar() {
  explorando = true;
  $('temas').hidden = true;
  $('resultados').hidden = false;
  desenharFichas();
  carregar(true);
}

function desenharFichas() {
  const lista = ativos();
  $('ativos').replaceChildren(
    botao(lista.length ? `Filtros (${lista.length})` : 'Filtros', abrirFiltros, { simbolo: 'filtro' }),
    ...[['movie', 'Filmes'], ['tv', 'Séries']].map(([id, nome]) => ficha(nome, filtro.tipo === id && explorando, () => {
      if (filtro.tipo !== id) filtro = { ...filtro, tipo: id, generos: [], duracao: '' };
      aplicar();
    })),
    ...lista.map(([nome, tirar]) => {
      const b = botao(nome, () => { tirar(); aplicar(); }, { simbolo: 'fechar', classe: 'ligado', rotulo: `Tirar filtro ${nome}` });
      return b;
    }),
    ...(lista.length > 1 ? [botao('Limpar tudo', () => { filtro = { ...structuredClone(PADRAO), tipo: filtro.tipo }; aplicar(); })] : []));
}

/** Antes de buscar: temas em blocos, cada um com a imagem de um filme. */
const BLOCOS = [['natal', 'Natal', 'grande'], ['herois', 'Super-heróis', 'alto'], ['fatos', 'Fatos reais', ''], ['espaco', 'Espaço', ''], ['tempo', 'Viagem no tempo', 'largo'],
  ['zumbis', 'Zumbis', ''], ['vampiros', 'Vampiros', ''], ['assalto', 'Assalto', 'largo']];
let blocosProntos = null;
function mostrarTemas() {
  blocosProntos ??= BLOCOS.map(([tema, nome, tamanho], n) => {
    const b = botao('', () => { filtro = { ...structuredClone(PADRAO), tema }; opcoesDe('movie').then(aplicar, aplicar); }, { classe: `bloco ${tamanho}` });
    b.append(criar('span', { classe: 'sobre-bloco' }, criar('b', { texto: nome })));
    populares({ tipo: 'movie', tema }).then((itens) => {
      const comFundo = itens.filter((i) => i.fundo);
      const item = comFundo[n % 3] ?? comFundo[0]; // temas vizinhos dividem os mesmos filmes
      if (!item) return;
      const img = criar('img', { alt: '', decoding: 'async' });
      img.src = `https://image.tmdb.org/t/p/w780${item.fundo}`;
      b.prepend(criar('span', { classe: 'colagem' }, img));
    }, () => {});
    return b;
  });
  $('temas').replaceChildren(...blocosProntos);
}

export function telaBuscar() {
  const inicial = !texto && !explorando;
  $('temas').hidden = !inicial;
  $('resultados').hidden = inicial;
  $('ativos').hidden = Boolean(texto);
  if (inicial) mostrarTemas();
  desenharFichas();
}

export function prepararBusca() {
  let espera;
  const buscar = () => {
    clearTimeout(espera);
    const novo = $('texto').value.trim();
    if (novo === texto) return;
    texto = novo;
    telaBuscar();
    if (texto || explorando) carregar(true);
    else vez += 1;
  };
  $('busca').addEventListener('submit', (e) => {
    e.preventDefault();
    $('texto').blur(); // fecha o teclado
    buscar();
  });
  $('texto').addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(buscar, 350);
  });
  $('mais').addEventListener('click', () => carregar(false));
}
