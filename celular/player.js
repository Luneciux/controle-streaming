import { $, STREAMINGS, criar, criarPoster, enderecoDaImagem, enviar, icone, noStreaming, pedir, recado } from './base.js';
import { conexao } from './conexao.js';
import { casa } from './perfis.js';

/* ---------- Controle do vídeo ---------- */

const INTERVALO = 350; // ignora toque duplo sem querer
const ESPERA_REPETIR = 450;
const RITMO_REPETIR = 200;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function comandar(acao) {
  try {
    await enviar('control', { action: acao });
    if ($('recado').classList.contains('erro')) recado('');
    return true;
  } catch (erro) {
    recado(erro.message, true);
    return false;
  }
}

function ligarBotao(bt) {
  const { acao } = bt.dataset;
  let ocupado = false;
  async function umaVez() {
    if (ocupado) return;
    ocupado = true;
    await Promise.all([comandar(acao), esperar(INTERVALO)]);
    ocupado = false;
  }
  if (!('repete' in bt.dataset)) return bt.addEventListener('click', umaVez);

  // Volume: um passo ao tocar e repetição moderada enquanto o dedo segura.
  let segurando = null;
  let peloDedo = false;
  const soltar = () => { segurando = null; };
  bt.addEventListener('pointerdown', async (evento) => {
    if (evento.button !== 0 || segurando) return;
    peloDedo = true;
    const vez = segurando = {};
    let certo = await comandar(acao);
    if (segurando === vez) await esperar(ESPERA_REPETIR);
    while (certo && segurando === vez) {
      certo = await comandar(acao);
      await esperar(RITMO_REPETIR);
    }
  });
  for (const tipo of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) bt.addEventListener(tipo, soltar);
  addEventListener('blur', soltar);
  document.addEventListener('visibilitychange', soltar);
  bt.addEventListener('contextmenu', (evento) => evento.preventDefault());
  // Teclado e leitor de tela geram só o click.
  bt.addEventListener('click', () => {
    if (!peloDedo) umaVez();
    peloDedo = false;
  });
}
document.querySelectorAll('[data-acao]').forEach(ligarBotao);

/* ---------- Player: o que o app abriu por último ---------- */

const GUARDADO = 'controle-assistindo';
export let aberto = null;
try { aberto = JSON.parse(localStorage.getItem(GUARDADO)); } catch { /* sem armazenamento */ }
let recadoSeguinte = ''; // aparece depois de trocar de tela
export function pegarRecado() {
  const texto = recadoSeguinte;
  recadoSeguinte = '';
  return texto;
}

function guardar(novo) {
  aberto = novo;
  try {
    if (novo) localStorage.setItem(GUARDADO, JSON.stringify(novo));
    else localStorage.removeItem(GUARDADO);
  } catch { /* só não sobrevive a atualizar a página */ }
  desenharPlayer();
}

export function assistir(novo, texto) {
  guardar(novo);
  if (location.hash === '#/player') return recado(texto);
  recadoSeguinte = texto;
  location.hash = '#/player';
}

function detalheAberto() {
  const nome = STREAMINGS[aberto.servico] ?? '';
  return aberto.nomeEpisodio ? `T${aberto.temporada}, ep. ${aberto.nomeEpisodio}` : nome;
}

export function desenharPlayer() {
  $('proximo').hidden = !aberto?.nomeEpisodio;
  $('ver-titulo').hidden = !aberto;
  $('capa').replaceChildren();
  if (!aberto) {
    $('assistindo').replaceChildren(criar('h1', { texto: 'Controle do vídeo' }),
      criar('p', { texto: 'Nada aberto pelo app. Os botões valem para o vídeo que estiver na frente no Chrome do notebook.' }));
    $('faixa').firstElementChild.replaceChildren();
    return;
  }
  $('ver-titulo').href = `#/${aberto.tipo}/${aberto.id}`;
  $('ver-titulo').lastElementChild.textContent = aberto.tipo === 'tv' ? 'Episódios' : 'Ver título';
  if (aberto.poster) {
    const img = criar('img', { alt: '', decoding: 'async' });
    img.src = enderecoDaImagem(aberto.poster, 780);
    $('capa').append(img);
  }
  const partes = [criar('h1', { texto: aberto.titulo })];
  partes.push(criar('p', { texto: [aberto.nomeEpisodio && detalheAberto(), STREAMINGS[aberto.servico]].filter(Boolean).join(' · ') }));
  $('assistindo').replaceChildren(...partes);
  $('faixa').firstElementChild.replaceChildren(criarPoster(aberto, 92),
    criar('span', {}, criar('b', { texto: aberto.titulo }), criar('small', { texto: detalheAberto() })));
}

/** O episódio seguinte na mesma temporada ou o primeiro da próxima. */
async function acharProximo({ id, temporada, episodio }) {
  const seguinte = (await pedir(`temporada/${id}/${temporada}`)).find((e) => e.numero > episodio);
  if (seguinte) return { temporada, ...seguinte };
  const { temporadas } = await pedir(`titulo/tv/${id}`);
  const proxima = temporadas.find((t) => temporada > 0 && t.numero > temporada);
  const primeiro = proxima && (await pedir(`temporada/${id}/${proxima.numero}`))[0];
  if (!primeiro) throw new Error('Este é o último episódio da lista.');
  return { temporada: proxima.numero, ...primeiro };
}

$('proximo').addEventListener('click', async () => {
  const bt = $('proximo');
  if (bt.disabled) return;
  bt.disabled = true;
  recado('Procurando o próximo episódio…', false, true);
  try {
    const { temporada, numero, nome } = await acharProximo(aberto);
    const { proprio } = await enviar('open', {
      tipo: 'tv', id: aberto.id, temporada, episodio: numero, service: aberto.servico, trocar: true, perfil: casa.eu?.id,
    });
    guardar({ ...aberto, temporada, episodio: numero, nomeEpisodio: `${numero}. ${nome}` });
    recado(proprio ? 'Enviado para o notebook.' : 'Sem link certo deste episódio. Abri a página da série no notebook; escolha por lá.');
  } catch (erro) {
    recado(erro.message, true);
  } finally {
    bt.disabled = false;
  }
});

$('fechar').addEventListener('click', async () => {
  if (!confirm('Fechar a aba do streaming no notebook?')) return;
  if (!await comandar('closetab')) return;
  guardar(null);
  recadoSeguinte = 'Aba fechada no notebook.';
  location.hash = '#/';
});

/* ---------- Estado do vídeo, informado pela extensão do Chrome ---------- */

function formatarTempo(total) {
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const dois = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dois(m)}:${dois(s)}` : `${m}:${dois(s)}`;
}

function desenharEstado(estado) {
  const [rotulo, simbolo] = !estado ? ['Play ou pausa', 'playpausa'] : estado.tocando ? ['Pausar', 'pausa'] : ['Continuar', 'play'];
  for (const el of document.querySelectorAll('[data-acao="playpause"]')) {
    if (el.getAttribute('aria-label') === rotulo && el.firstElementChild) continue;
    el.replaceChildren(icone(simbolo));
    el.setAttribute('aria-label', rotulo);
  }
  $('andamento').hidden = !estado;
  $('faixa-barra').hidden = !estado?.duracao;
  $('faixa-barra').value = estado?.duracao ? Math.min(estado.tempo / estado.duracao, 1) : 0;
  if (!estado) return;
  $('barra').hidden = !estado.duracao;
  $('barra').value = estado.duracao ? Math.min(estado.tempo / estado.duracao, 1) : 0;
  $('tempo').replaceChildren(criar('span', { texto: formatarTempo(estado.tempo) }), ...(estado.duracao ? [criar('span', { texto: formatarTempo(estado.duracao) })] : []));
}

const SITUACOES = {
  procurando: (nome) => `Procurando ${noStreaming(nome)}…`,
  abrindo: () => 'Abrindo o filme…',
  abriu: () => 'Achei e abri no notebook.',
  varios: () => 'Achei mais de um. Escolha no notebook.',
  nenhum: (nome) => `Não achei ${noStreaming(nome)}. Tente por lá no notebook.`,
  login: (nome, motivo) => (motivo === 'perfil'
    ? `${nome} está pedindo o perfil. Escolha o perfil no notebook, que eu continuo.`
    : `${nome} abriu a página de entrada. Entre na sua conta no notebook, nessa mesma aba, que eu continuo.`),
  cansou: (nome) => `Esperei você entrar em ${nome} e parei. Toque em Procurar de novo.`,
  'sem-campo': (nome) => `Não achei o campo de busca. Procure ${noStreaming(nome)} pelo notebook.`,
  parou: () => 'Parei a busca porque mexeram no notebook.',
  'sem-play': () => 'Abri a página do filme, mas não achei o botão de assistir. Dê o play no notebook.',
  'sem-resposta': () => 'A extensão do Chrome não respondeu. Escolha o título no notebook.',
};

function desenharBusca(busca) {
  const desta = busca && aberto && busca.id === aberto.id && busca.tipo === aberto.tipo && busca.servico === aberto.servico;
  $('aviso-busca').hidden = !desta;
  if (!desta) return;
  const texto = busca.situacao === 'abriu' && busca.tipo === 'tv'
    ? 'Achei a série. Escolha o episódio no notebook.' : SITUACOES[busca.situacao](STREAMINGS[busca.servico], busca.motivo);
  if ($('busca-texto').textContent !== texto) $('busca-texto').textContent = texto;
  const deuCerto = ['procurando', 'abrindo', 'abriu'].includes(busca.situacao);
  $('busca-passo').textContent = deuCerto || !busca.passo ? '' : `Etapa: ${busca.passo}`;
  $('nao-era').hidden = !busca.achado;
}

$('nao-era').addEventListener('click', async () => {
  try {
    await enviar('esquecer', { tipo: aberto.tipo, id: aberto.id, service: aberto.servico });
    $('aviso-busca').hidden = true;
    recado('Link apagado.');
  } catch (erro) {
    recado(erro.message, true);
  }
});

let mexendoEmPular = false;
export async function acompanhar() {
  const interessa = conexao.ligado && !document.hidden && (!$('player').hidden || !$('faixa').hidden);
  if (interessa) {
    try {
      const { estado, pular, busca, extensao, extensaoAntiga } = await pedir('player');
      $('sem-extensao').hidden = extensao && !extensaoAntiga;
      $('sem-extensao').textContent = extensaoAntiga
        ? 'A extensão do Chrome está desatualizada. Recarregue-a em chrome://extensions no notebook.'
        : 'Isso e o tempo do vídeo dependem da extensão instalada no Chrome do notebook.';
      desenharEstado(estado);
      desenharBusca(busca);
      if (!mexendoEmPular) $('pular').checked = pular;
    } catch {
      desenharEstado(null);
    }
  }
  setTimeout(acompanhar, 1000);
}

$('pular').addEventListener('change', async () => {
  mexendoEmPular = true;
  try {
    await enviar('pular', { ligado: $('pular').checked });
  } catch (erro) {
    recado(erro.message, true);
  } finally {
    mexendoEmPular = false;
  }
});

desenharPlayer();
desenharEstado(null);
