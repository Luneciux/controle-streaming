import { $, STREAMINGS, abrirJanela, botao, criar, criarAvatar, criarBarra, criarPoster, criarQuadro, enderecoDaImagem, icone, nomeDoTipo, pedir, plural } from './base.js';
import { cartao, salvarEmLista } from './listas.js';
import { casa, streamingsDaCasa } from './perfis.js';

/* ---------- Fileiras ---------- */

/** Só pede ao notebook quando a fileira chega perto da tela. */
const vigia = new IntersectionObserver((entradas) => {
  for (const { isIntersecting, target } of entradas) {
    if (!isIntersecting) continue;
    vigia.unobserve(target);
    target.carregar();
  }
}, { rootMargin: '500px' });

const populares = (filtros) => pedir(`populares?${new URLSearchParams(filtros)}`).then((r) => r.itens);

/** origem = itens prontos, ou os filtros da busca. Com filtros, a seta abre a lista inteira. */
function fileira(nome, origem, desenho = cartao) {
  const fila = criar('div', { classe: 'fila' }, ...Array.from({ length: 5 }, () => criar('div', { classe: 'cartao' }, criar('div', { classe: 'poster espera' }))));
  const pronta = Array.isArray(origem);
  const titulo = pronta ? criar('span', { texto: nome }) : botao(nome, () => verTudo(origem), { simbolo: 'direita', classe: 'texto', rotulo: `${nome}: ver tudo` });
  const area = criar('section', { classe: 'fileira' }, criar('h2', {}, titulo), fila);
  const mostrar = (itens) => (itens.length ? fila.replaceChildren(...itens.map((i) => desenho(i))) : area.remove());
  if (pronta) mostrar(origem);
  else {
    area.carregar = () => populares(origem).then(mostrar, () => area.remove());
    vigia.observe(area);
  }
  return area;
}

const motivo = ({ porque }) => porque && `Porque você ${porque.salvou ? 'salvou' : 'abriu'} ${porque.titulo}`;

function cartaoDeContinuar(item) {
  const { progresso } = item;
  const falta = progresso && Math.max(1, Math.round((progresso.duracao - progresso.tempo) / 60));
  const quadro = criarQuadro(item.fundo, 500);
  if (progresso) quadro.append(criarBarra(progresso.tempo / progresso.duracao, 'Quanto já foi visto'));
  return criar('a', { classe: 'continuar', href: `#/${item.tipo}/${item.id}` }, quadro, criar('b', { texto: item.titulo }),
    criar('small', { texto: [item.episodio && `T${item.temporada}, ep. ${item.episodio}`, falta ? `${falta >= 60 ? `${Math.floor(falta / 60)} h ${falta % 60}` : falta} min restantes` : STREAMINGS[item.servico]].filter(Boolean).join(' · ') }));
}

/* ---------- Início ---------- */

let streamingDoInicio = '';

/** Pôsteres grandes que encaixam ao deslizar. O texto e a luz de fundo seguem o do meio. */
function carrossel(itens) {
  const luz = criar('div', { classe: 'luz' });
  const pista = criar('div', { classe: 'pista' }, ...itens.map((i) => criar('a', { href: `#/${i.tipo}/${i.id}`, rotulo: i.titulo }, criarPoster(i, 500))));
  const texto = criar('div', { classe: 'chamada' });
  const pontos = criar('div', { classe: 'pontos' }, ...itens.map(() => criar('i')));
  pontos.setAttribute('aria-hidden', 'true');
  let atual = -1;
  function mostrar(n) {
    if (n === atual) return;
    atual = n;
    const item = itens[n];
    [...pontos.children].forEach((p, i) => p.classList.toggle('ativo', i === n));
    [...pista.children].forEach((p, i) => p.classList.toggle('ativo', i === n));
    const img = criar('img', { alt: '' });
    img.src = enderecoDaImagem(item.poster, 92);
    luz.replaceChildren(img);
    texto.replaceChildren(criar('h2', { texto: item.titulo }),
      criar('p', { texto: motivo(item) || [nomeDoTipo(item.tipo), item.ano, item.nota && `nota ${item.nota.toLocaleString('pt-BR')}`].filter(Boolean).join(' · ') }),
      criar('div', { classe: 'acoes' }, criar('a', { classe: 'botao principal', href: `#/${item.tipo}/${item.id}` }, icone('play'), criar('span', { classe: 'so-ligado', texto: 'Assistir' }), criar('span', { classe: 'so-desligado', texto: 'Ver título' })),
        botao('', () => salvarEmLista(item), { simbolo: 'mais', classe: 'redondo', rotulo: `Adicionar ${item.titulo} à lista` })));
  }
  const olho = new IntersectionObserver((entradas) => {
    for (const e of entradas) if (e.isIntersecting) mostrar([...pista.children].indexOf(e.target));
  }, { root: pista, rootMargin: innerWidth >= 768 ? '0px -75% 0px 0px' : '0px -45% 0px -45%' });
  for (const a of pista.children) olho.observe(a);
  mostrar(0);
  return [luz, pista, texto, pontos];
}

function saudacao() {
  const hora = new Date().getHours();
  return `${hora < 5 || hora >= 18 ? 'Boa noite' : hora < 12 ? 'Bom dia' : 'Boa tarde'}${casa.eu ? `, ${casa.eu.nome}` : ''}`;
}

export async function telaInicio(area) {
  const destaque = criar('div', { classe: 'destaque' }, criar('div', { classe: 'pista' }, criar('span', { classe: 'poster espera' })));
  const fileiras = criar('div');
  const marcas = criar('div', { classe: 'fila marcas', role: 'group', rotulo: 'Streaming' });
  const perfil = criar('a', { classe: 'eu', href: '#/perfil', rotulo: 'Perfil' }, criarAvatar(casa.eu));
  area.replaceChildren(criar('div', { classe: 'topo' }, criar('h1', { texto: saudacao() }), perfil), marcas, destaque, fileiras);

  if (!streamingsDaCasa().some(([id]) => id === streamingDoInicio)) streamingDoInicio = '';
  pedir('logos').catch(() => ({})).then((logos) => marcas.replaceChildren(...streamingsDaCasa().map(([id, nome]) => {
    const b = criar('button', { rotulo: nome });
    if (logos[id]) {
      const img = criar('img', { alt: '', decoding: 'async' });
      img.src = enderecoDaImagem(logos[id], 92);
      b.append(img);
    }
    b.append(criar('span', { texto: nome }));
    b.setAttribute('aria-pressed', String(id === streamingDoInicio));
    b.addEventListener('click', () => {
      streamingDoInicio = id === streamingDoInicio ? '' : id;
      for (const outro of marcas.children) outro.setAttribute('aria-pressed', String(outro === b && streamingDoInicio !== ''));
      preencher();
    });
    return b;
  })));

  let vezInicio = 0;
  async function preencher() {
    const minha = ++vezInicio;
    const so = streamingDoInicio ? { streaming: streamingDoInicio } : {};
    const emAlta = await populares({ tipo: 'movie', ...so });
    let pessoal = { continuar: [], praVoce: [], juntos: [] };
    if (casa.eu && !streamingDoInicio) pessoal = await pedir(`inicio?perfil=${casa.eu.id}`);
    if (minha !== vezInicio) return;
    const { continuar, praVoce, juntos } = pessoal;
    const grandes = (praVoce.length ? praVoce : emAlta).filter((i) => i.poster).slice(0, 7);
    if (grandes.length) destaque.replaceChildren(...carrossel(grandes));
    const generos = { 28: 'Ação', 35: 'Comédia', 16: 'Animação', 53: 'Suspense', 878: 'Ficção científica', 10749: 'Romance' };
    fileiras.replaceChildren(
      ...(continuar.length ? [fileira('Continuar assistindo', continuar, cartaoDeContinuar)] : []),
      fileira('Filmes em alta', { tipo: 'movie', ...so }),
      fileira('Séries em alta', { tipo: 'tv', ...so }),
      ...(praVoce.length > 7 ? [fileira('Para você', praVoce.slice(7))] : []),
      ...(juntos.length ? [fileira('Para ver juntos', juntos)] : []),
      fileira('Bem avaliados', { tipo: 'movie', ordem: 'nota', ...so }),
      ...(streamingDoInicio ? [] : streamingsDaCasa().map(([id, nome]) => fileira(nome, { tipo: 'movie', streaming: id }))),
      ...Object.entries(generos).map(([id, nome]) => fileira(nome, { tipo: 'movie', generos: id, ...so })));
  }
  await preencher();
}

/* ---------- Buscar ---------- */

const PADRAO = { tipo: 'movie', streaming: '', generos: [], tema: '', idade: '', pais: '', de: '', ate: '', duracao: '', nota: '', ordem: 'populares' };
let filtro = structuredClone(PADRAO);
let texto = '';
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

let carregou = false;
function aplicar() {
  carregou = true;
  desenharFichas();
  carregar(true);
}

function desenharFichas() {
  const lista = ativos();
  $('ativos').replaceChildren(
    botao(lista.length ? `Filtros (${lista.length})` : 'Filtros', abrirFiltros, { simbolo: 'filtro' }),
    ...[['movie', 'Filmes'], ['tv', 'Séries']].map(([id, nome]) => ficha(nome, filtro.tipo === id, () => {
      if (filtro.tipo !== id) filtro = { ...filtro, tipo: id, generos: [], duracao: '' };
      aplicar();
    })),
    ...lista.map(([nome, tirar]) => {
      const b = botao(nome, () => { tirar(); aplicar(); }, { simbolo: 'fechar', classe: 'ligado', rotulo: `Tirar filtro ${nome}` });
      return b;
    }),
    ...(lista.length > 1 ? [botao('Limpar tudo', () => { filtro = { ...structuredClone(PADRAO), tipo: filtro.tipo }; aplicar(); })] : []));
}

/** Da seta de uma fileira para a busca, com os mesmos filtros. */
function verTudo({ generos, ...filtros }) {
  $('texto').value = '';
  texto = '';
  filtro = { ...structuredClone(PADRAO), ...filtros, generos: generos ? [Number(generos)] : [] };
  opcoesDe(filtro.tipo).catch(() => {}).then(() => {
    aplicar();
    location.hash = '#/buscar';
  });
}

export function telaBuscar() {
  $('ativos').hidden = Boolean(texto);
  desenharFichas();
  if (!carregou) aplicar(); // na primeira vez, o que está em alta
}

export function prepararBusca() {
  let espera;
  const buscar = () => {
    clearTimeout(espera);
    const novo = $('texto').value.trim();
    if (novo === texto) return;
    texto = novo;
    telaBuscar();
    carregar(true);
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
