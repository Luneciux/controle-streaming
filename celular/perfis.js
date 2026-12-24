import { $, STREAMINGS, abrirJanela, botao, criar, criarAvatar, enviar, icone, pedir, recado } from './base.js';

const GUARDADO = 'controle-perfil';
const LADO_FOTO = 320;
export const casa = { streamings: null, perfis: [], listas: [], eu: null };
/** Os streamings da casa: [id, nome]. */
export const streamingsDaCasa = () => Object.entries(STREAMINGS).filter(([id]) => !casa.streamings || casa.streamings.includes(id));

let meuId = null;
try { meuId = localStorage.getItem(GUARDADO); } catch { /* sem armazenamento */ }

export async function carregarPessoas() {
  Object.assign(casa, await pedir('pessoas'));
  casa.eu = casa.perfis.find((p) => p.id === meuId) ?? null;
  $('nav-avatar').replaceChildren(casa.eu ? criarAvatar(casa.eu) : icone('perfil'));
}

export const perfilDe = (id) => casa.perfis.find((p) => p.id === id);

export function escolherPerfil(perfil) {
  meuId = perfil.id;
  try { localStorage.setItem(GUARDADO, meuId); } catch { /* só não lembra depois */ }
}

/** Reduz no aparelho antes de enviar: quadrado do meio, JPEG pequeno. */
async function reduzirFoto(arquivo) {
  const imagem = await createImageBitmap(arquivo);
  const lado = Math.min(imagem.width, imagem.height);
  const tela = criar('canvas', { width: LADO_FOTO, height: LADO_FOTO });
  tela.getContext('2d').drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, LADO_FOTO, LADO_FOTO);
  return tela.toDataURL('image/jpeg', 0.85).split(',')[1];
}

function editarPerfil(perfil, aoSalvar) {
  let avatar = perfil?.avatar ?? null;
  let vez = 0;
  const nome = criar('input', { id: 'perfil-nome', maxLength: 20, autocomplete: 'off', value: perfil?.nome ?? '' });
  const previa = criar('div', { classe: 'previa' });
  const opcoes = criar('div', { classe: 'fotos' });
  const mostrarPrevia = () => previa.replaceChildren(criarAvatar({ nome: nome.value || '?', avatar }, 'grande'));
  nome.addEventListener('input', () => { if (!avatar) mostrarPrevia(); });

  function usar(novo) {
    avatar = novo;
    recado('');
    mostrarPrevia();
    for (const b of opcoes.children) b.setAttribute?.('aria-pressed', String(b.dataset?.avatar === avatar));
  }

  async function procurarFotos(texto) {
    const minha = ++vez;
    opcoes.replaceChildren(criar('p', { texto: 'Carregando fotos…' }));
    try {
      const fotos = await pedir(`avatares?q=${encodeURIComponent(texto)}`);
      if (minha !== vez) return;
      if (!fotos.length) return opcoes.replaceChildren(criar('p', { texto: 'Nenhuma foto encontrada.' }));
      opcoes.replaceChildren(...fotos.map((f) => {
        const b = botao('', () => usar(f.imagem), { rotulo: f.nome });
        b.dataset.avatar = f.imagem;
        b.setAttribute('aria-pressed', String(f.imagem === avatar));
        b.append(criarAvatar({ nome: f.nome, avatar: f.imagem }), criar('small', { texto: f.nome }));
        return b;
      }));
    } catch (erro) {
      if (minha === vez) opcoes.replaceChildren(criar('p', { classe: 'erro', texto: erro.message }));
    }
  }

  const busca = criar('input', { id: 'perfil-busca', type: 'search', maxLength: 100, placeholder: 'Filme ou série do personagem', autocomplete: 'off' });
  busca.setAttribute('aria-label', 'Filme ou série do personagem');
  let espera;
  busca.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => procurarFotos(busca.value.trim()), 400);
  });

  const arquivo = criar('input', { id: 'perfil-arquivo', type: 'file', accept: 'image/*', hidden: true });
  arquivo.addEventListener('change', async () => {
    if (!arquivo.files[0]) return;
    try {
      usar((await enviar('foto', { jpeg: await reduzirFoto(arquivo.files[0]) })).avatar);
    } catch (erro) {
      recado(erro instanceof DOMException ? 'Não consegui abrir essa foto.' : erro.message, true);
    }
  });

  const salvar = botao(perfil ? 'Salvar' : 'Criar perfil', async () => {
    try {
      if (!nome.value.trim()) return nome.focus();
      if (!avatar) return recado('Escolha uma foto.', true);
      const salvo = await enviar('perfil', { ...(perfil && { id: perfil.id }), nome: nome.value, avatar });
      fechar();
      aoSalvar(salvo);
    } catch (erro) {
      recado(erro.message, true);
    }
  }, { classe: 'principal cheio' });

  const { fechar } = abrirJanela(perfil ? 'Editar perfil' : 'Novo perfil',
    criar('div', { classe: 'dados-perfil' }, previa, criar('div', {}, criar('label', { texto: 'Nome', htmlFor: 'perfil-nome' }), nome)),
    criar('h3', { texto: 'Foto' }), busca, arquivo,
    botao('Usar foto do celular', () => arquivo.click(), { simbolo: 'camera', classe: 'cheio' }), opcoes,
    criar('div', { classe: 'pe-janela' }, salvar));
  mostrarPrevia();
  procurarFotos('');
}

/** O que a casa assina decide o que aparece no app inteiro. */
function telaStreamings(area, aoSalvar) {
  const escolhidos = new Set(casa.streamings ?? []);
  const fichas = Object.entries(STREAMINGS).map(([id, nome]) => {
    const b = botao(nome, () => {
      if (!escolhidos.delete(id)) escolhidos.add(id);
      b.setAttribute('aria-pressed', String(escolhidos.has(id)));
    });
    b.setAttribute('aria-pressed', String(escolhidos.has(id)));
    return b;
  });
  area.replaceChildren(
    criar('h1', { texto: 'Quais streamings vocês assinam?' }),
    criar('div', { classe: 'fichas centradas' }, ...fichas),
    botao('Salvar', async () => {
      if (!escolhidos.size) return recado('Escolha pelo menos um.', true);
      try {
        await enviar('streamings', { streamings: [...escolhidos] });
        aoSalvar();
      } catch (erro) {
        recado(erro.message, true);
      }
    }, { classe: 'principal' }),
  );
}

export async function telaPerfis(area) {
  await carregarPessoas();
  let editando = false;
  const recomecar = () => telaPerfis(area).catch((erro) => recado(erro.message, true));

  if (!casa.streamings) return telaStreamings(area, recomecar);

  function desenhar() {
    const cartoes = casa.perfis.map((p) => {
      const b = botao('', () => {
        if (editando) return editarPerfil(p, recomecar);
        escolherPerfil(p);
        location.hash = '#/';
      }, { classe: 'perfil', rotulo: editando ? `Editar ${p.nome}` : p.nome });
      if (p.id === casa.eu?.id) b.setAttribute('aria-current', 'true');
      b.append(criarAvatar(p, 'grande'), criar('span', { texto: p.nome }));
      if (editando) b.append(icone('lapis'));
      return b;
    });
    const novo = botao('', () => editarPerfil(null, (p) => {
      if (casa.eu) return recomecar();
      escolherPerfil(p); // o primeiro perfil criado neste aparelho é o dele
      location.hash = '#/';
    }), { classe: 'perfil novo', rotulo: 'Novo perfil' });
    novo.append(criar('span', { classe: 'avatar grande vazio' }, icone('mais')), criar('span', { texto: 'Novo perfil' }));
    area.replaceChildren(
      criar('h1', { texto: casa.perfis.length ? 'Quem está assistindo?' : 'Crie o seu perfil' }),
      criar('div', { classe: 'perfis' }, ...cartoes, casa.perfis.length < 8 && novo),
      ...(casa.perfis.length ? [botao(editando ? 'Pronto' : 'Editar perfis', () => { editando = !editando; desenhar(); }, { classe: 'centro' })] : []),
      botao('Meus streamings', () => telaStreamings(area, recomecar)),
    );
  }
  desenhar();
}
