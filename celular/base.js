export const STREAMINGS = { netflix: 'Netflix', prime: 'Prime Video', hbo: 'HBO Max', disney: 'Disney+', crunchyroll: 'Crunchyroll' };
export const $ = (id) => document.getElementById(id);

/** Todo texto entra por textContent, nunca como marcação. */
export function criar(tag, { texto, classe, rotulo, ...props } = {}, ...filhos) {
  const el = document.createElement(tag);
  if (texto !== undefined) el.textContent = texto;
  if (classe) el.className = classe;
  if (rotulo) el.setAttribute('aria-label', rotulo);
  if (tag === 'button') el.type = 'button';
  Object.assign(el, props);
  el.append(...filhos.filter(Boolean));
  return el;
}

export function icone(nome) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icone');
  const uso = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  uso.setAttribute('href', `#i-${nome}`);
  svg.append(uso);
  return svg;
}

export function botao(texto, aoTocar, { classe, simbolo, rotulo } = {}) {
  const el = criar('button', { classe, rotulo }, simbolo && icone(simbolo), texto && criar('span', { texto }));
  el.addEventListener('click', aoTocar);
  return el;
}

/** Na versão hospedada, celular/local.js responde no lugar do notebook. */
export const hospedado = !/^\/c\/[^/]+\//.test(location.pathname);
export const ganchos = {
  atender: null,
  foto: async (avatar) => `foto/${avatar.slice(5)}.jpg`,
  pendentes: async () => 0,
  aoSincronizar: () => {},
};

async function chamar(caminho, corpo, opcoes) {
  if (ganchos.atender) return ganchos.atender(caminho, corpo, opcoes);
  let resposta;
  try {
    resposta = await fetch(`api/${caminho}`, {
      ...(corpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }),
      signal: opcoes?.espera && AbortSignal.timeout(opcoes.espera),
    });
  } catch {
    throw new Error('Não consegui falar com o notebook. Confira se o programa está aberto e o Wi-Fi é o mesmo.');
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || 'Algo deu errado no notebook.');
  return dados;
}

export const pedir = (caminho, opcoes) => chamar(caminho, null, opcoes);
export const enviar = (caminho, corpo) => chamar(caminho, corpo);

/** Sem imagem, mostra o nome no mesmo espaço, para nada pular. */
export function criarPoster(item, largura = 342) {
  const vazio = () => criar('div', { classe: 'poster vazio', texto: item.titulo ?? '' });
  if (!item.poster) return vazio();
  const img = criar('img', { classe: 'poster', alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(vazio()));
  img.src = `https://image.tmdb.org/t/p/w${largura}${item.poster}`;
  return img;
}

export const enderecoDaImagem = (caminho, largura) => `https://image.tmdb.org/t/p/w${largura}${caminho}`;

/** Imagem horizontal. Sem ela, fica o espaço escuro. */
export function criarQuadro(caminho, largura = 300) {
  const quadro = criar('span', { classe: 'quadro' });
  if (!caminho) return quadro;
  const img = criar('img', { alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.remove());
  img.src = enderecoDaImagem(caminho, largura);
  quadro.append(img);
  return quadro;
}

export function criarBarra(parte, rotulo) {
  return criar('progress', { max: 1, value: Math.min(parte, 1), rotulo });
}

export function criarAvatar(perfil, classe = '') {
  const vazio = () => criar('span', { classe: `avatar vazio ${classe}`, texto: (perfil?.nome ?? '?').slice(0, 1).toUpperCase() });
  if (!perfil?.avatar) return vazio();
  const img = criar('img', { classe: `avatar ${classe}`, alt: '', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(vazio()));
  if (perfil.avatar.startsWith('foto:')) ganchos.foto(perfil.avatar).then((endereco) => { img.src = endereco; }, () => img.replaceWith(vazio()));
  else img.src = `https://image.tmdb.org/t/p/w342${perfil.avatar}`;
  return img;
}

export const noStreaming = (nome) => `${/^(Netflix|HBO|Crunchyroll)/.test(nome) ? 'na' : 'no'} ${nome}`;
export const nomeDoTipo = (tipo) => (tipo === 'movie' ? 'Filme' : 'Série');
export const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

/* ---------- Recado no rodapé ---------- */

let relogio;
/** acao = { texto, fazer } mostra um botão no recado, como Desfazer. */
export function recado(texto, erro = false, fica = false, acao = null) {
  clearTimeout(relogio);
  // Com uma janela aberta, o rodapé fica atrás dela.
  const janela = document.querySelector('dialog[open]');
  janela?.querySelector('.erro-janela')?.remove();
  if (janela && texto) return janela.querySelector('.topo-janela').after(criar('p', { classe: 'erro erro-janela', role: 'alert', texto }));
  const partes = texto ? [criar('span', { texto })] : [];
  if (acao) partes.push(botao(acao.texto, () => { recado(''); acao.fazer(); }));
  $('recado').replaceChildren(...partes);
  $('recado').classList.toggle('erro', erro);
  if (texto && !fica) relogio = setTimeout(() => recado(''), 7000);
}

/** Janela que sobe do rodapé. Fecha no X, em Esc ou tocando fora. */
export function abrirJanela(titulo, ...conteudo) {
  const janela = criar('dialog', { classe: 'janela' });
  const fechar = () => janela.close();
  janela.append(criar('div', { classe: 'topo-janela' }, criar('h2', { texto: titulo }), botao('', fechar, { simbolo: 'fechar', rotulo: 'Fechar', classe: 'redondo' })), ...conteudo);
  janela.addEventListener('click', (e) => { if (e.target === janela) fechar(); });
  janela.addEventListener('close', () => janela.remove());
  document.body.append(janela);
  janela.showModal();
  return { janela, fechar };
}
