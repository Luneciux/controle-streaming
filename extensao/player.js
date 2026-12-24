// Só clica em botões que o próprio site mostra e já liberou. Não adianta,
// acelera, esconde nem bloqueia anúncios. Daqui só saem o streaming, tocando ou
// pausado, o tempo e a duração.
(() => {
  const RITMO = 500;
  const ENVIO_MINIMO = 1000;
  const SINAL_DE_VIDA = 3000; // pausado, nada muda, mas o celular precisa saber que ainda vale
  const ESPERA_DO_PLAY = 2500; // dá tempo de o site começar sozinho

  const servico = streamingDaPagina(location.hostname);
  if (!servico) return;
  const { seletor } = STREAMINGS_DA_EXTENSAO[servico];

  let pular = true;
  let jaClicados = new Set();
  let ultimo = { texto: '', quando: 0 };
  let enviando = false;

  /** O maior vídeo da tela. Fora do player (catálogo, conta), não há. */
  function acharVideo() {
    let maior = null;
    let area = innerWidth * innerHeight * 0.4;
    for (const video of procurarTudo(document, 'video')) {
      const { width, height } = video.getBoundingClientRect();
      if (width * height > area && video.checkVisibility()) {
        maior = video;
        area = width * height;
      }
    }
    return maior;
  }

  /* ---------- Pular ---------- */

  function clicarEmPular() {
    const agora = new Set();
    for (const botao of procurarTudo(document, 'button, [role="button"]')) {
      const serve = [botao.getAttribute('aria-label'), botao.textContent].some(ehDePular) || (seletor && botao.matches(seletor));
      if (!serve || botao.disabled || botao.getAttribute('aria-disabled') === 'true' || !estaVisivel(botao)) continue;
      agora.add(botao);
      if (!jaClicados.has(botao)) botao.click(); // uma vez por aparição
    }
    jaClicados = agora;
  }

  /* ---------- Play de um vídeo que o app acabou de abrir ---------- */

  let desistiu = false; // já tocou ou a pessoa mexeu: nunca mais tira da pausa
  let pausadoDesde = 0;
  let tentouVideo = false;
  let pediuTecla = false;
  for (const evento of ['pointerdown', 'keydown']) {
    addEventListener(evento, (e) => { if (e.isTrusted) desistiu = true; }, { capture: true, passive: true });
  }
  document.addEventListener('playing', () => { desistiu = true; }, true);

  async function darPlay(video) {
    if (desistiu || pediuTecla || video.readyState < 3) return;
    pausadoDesde ||= Date.now();
    if (Date.now() - pausadoDesde < ESPERA_DO_PLAY) return;
    if (!tentouVideo) {
      tentouVideo = true;
      await video.play().then(() => { desistiu = true; }, () => {});
      return;
    }
    // O Chrome recusou o som sem uma tecla: pede a barra de espaço, uma vez só.
    if (video.paused && !document.hidden && document.hasFocus()) {
      pediuTecla = true;
      await chrome.runtime.sendMessage({ tipo: 'play', servico });
    }
  }

  /* ---------- Estado ---------- */

  async function informar(video) {
    const estado = {
      servico,
      tocando: !video.paused && !video.ended,
      tempo: Math.floor(video.currentTime) || 0,
      duracao: Number.isFinite(video.duration) ? Math.floor(video.duration) : null,
    };
    const texto = JSON.stringify(estado);
    const passou = Date.now() - ultimo.quando;
    if (enviando || passou < (texto === ultimo.texto ? SINAL_DE_VIDA : ENVIO_MINIMO)) return null;
    ultimo = { texto, quando: Date.now() };
    enviando = true;
    try {
      return await chrome.runtime.sendMessage({ tipo: 'estado', ...estado, idade: Math.floor(performance.now()) });
    } finally {
      enviando = false;
    }
  }

  let podeDarPlay = false;
  const relogio = setInterval(async () => {
    if (!chrome.runtime?.id) return clearInterval(relogio); // extensão recarregada ou removida
    if (document.hidden) return;
    const video = acharVideo();
    if (!video) return;
    if (!video.paused) desistiu = true;
    if (pular) clicarEmPular();
    try {
      const resposta = await informar(video);
      if (resposta) {
        pular = resposta.pular;
        podeDarPlay = resposta.play;
      }
      if (podeDarPlay && video.paused) await darPlay(video);
    } catch { /* programa do notebook fechado: tenta de novo depois */ }
  }, RITMO);
})();
