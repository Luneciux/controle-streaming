import { abrirJanela, botao, criar, criarAvatar, criarPoster, enviar, icone, nomeDoTipo, plural, recado } from './base.js';
import { carregarPessoas, casa, perfilDe } from './perfis.js';

const naLista = (lista, { tipo, id }) => lista.itens.some((i) => i.tipo === tipo && i.id === id);

/** Sem perfil não há como saber quem salvou. */
function temPerfil() {
  if (casa.eu) return true;
  location.hash = '#/perfil';
  recado('Escolha quem está assistindo para usar as listas.');
  return false;
}

/** Janela com um campo só, para criar ou renomear. */
function pedirNome(titulo, valor, aoSalvar) {
  const campo = criar('input', { id: 'lista-nome', maxLength: 40, autocomplete: 'off', value: valor });
  const formulario = criar('form', {}, criar('label', { texto: 'Nome da lista', htmlFor: 'lista-nome' }), campo,
    criar('button', { type: 'submit', classe: 'principal cheio', texto: 'Salvar' }));
  formulario.lastChild.type = 'submit';
  const { fechar } = abrirJanela(titulo, formulario);
  formulario.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!campo.value.trim()) return;
    try {
      await aoSalvar(campo.value);
      fechar();
    } catch (erro) {
      recado(erro.message, true);
    }
  });
  campo.focus();
}

/** Escolher em quais listas o título fica. */
export async function salvarEmLista(titulo, aoMudar = () => {}) {
  if (!temPerfil()) return;
  const area = criar('div', { classe: 'escolhas' });
  const desenhar = () => area.replaceChildren(...casa.listas.map((lista) => {
    const dentro = naLista(lista, titulo);
    const b = botao('', async () => {
      b.disabled = true;
      try {
        await enviar('lista/item', { lista: lista.id, perfil: casa.eu.id, tipo: titulo.tipo, id: titulo.id, dentro: !dentro });
        await carregarPessoas();
      } catch (erro) {
        recado(erro.message, true);
      }
      desenhar();
    }, { classe: 'escolha', simbolo: dentro ? 'certo' : 'mais' });
    b.setAttribute('aria-pressed', String(dentro));
    b.append(criar('span', { texto: lista.nome }), criarAvatar(perfilDe(lista.dono), 'mini'));
    return b;
  }));
  try {
    await carregarPessoas();
  } catch (erro) {
    return recado(erro.message, true);
  }
  if (!temPerfil()) return;
  desenhar();
  const { janela } = abrirJanela('Adicionar à lista', criar('p', { texto: titulo.titulo }), area,
    botao('Nova lista', () => pedirNome('Nova lista', '', async (nome) => {
      const lista = await enviar('lista', { nome, perfil: casa.eu.id });
      await enviar('lista/item', { lista: lista.id, perfil: casa.eu.id, tipo: titulo.tipo, id: titulo.id, dentro: true });
      await carregarPessoas();
      desenhar();
    }), { simbolo: 'mais', classe: 'cheio' }));
  janela.addEventListener('close', () => aoMudar());
}

/** Pôster que abre o título. Usado em todas as fileiras e grades. */
export function cartao(item, legenda) {
  return criar('div', { classe: 'cartao' }, criar('a', { href: `#/${item.tipo}/${item.id}` },
    criarPoster(item), criar('b', { texto: item.titulo }), legenda && criar('small', { texto: legenda })));
}

/** Em quantas listas o título está e se já foi visto em alguma. */
export function situacaoNasListas({ tipo, id }) {
  const itens = casa.listas.flatMap((l) => l.itens.filter((i) => i.tipo === tipo && i.id === id).map((i) => ({ lista: l.id, visto: i.visto })));
  return { salvo: itens.length > 0, visto: itens.some((i) => i.visto), itens };
}

/* ---------- Biblioteca ---------- */

let deQuem = 'todas';
let escolhida = null; // a lista aberta

export async function telaListas(area, id) {
  await carregarPessoas();
  if (id) {
    escolhida = id;
    deQuem = 'todas';
  }

  const nova = () => temPerfil() && pedirNome('Nova lista', '', async (nome) => {
    escolhida = (await enviar('lista', { nome, perfil: casa.eu.id })).id;
    deQuem = 'todas';
    await telaListas(area);
  });
  const topo = criar('div', { classe: 'topo' }, criar('h1', { texto: 'Biblioteca' }), botao('', nova, { simbolo: 'mais', classe: 'redondo', rotulo: 'Nova lista' }));
  if (!casa.listas.length) {
    return area.replaceChildren(topo, criar('div', { classe: 'nada' },
      criar('p', { texto: 'Guarde aqui o que vocês querem ver.' }), botao('Criar uma lista', nova, { classe: 'principal' })));
  }

  const donos = casa.perfis.filter((p) => casa.listas.some((l) => l.dono === p.id));
  if (deQuem !== 'todas' && !donos.some((p) => p.id === deQuem)) deQuem = 'todas';
  const pessoas = criar('div', { classe: 'pilulas' });
  const nomes = criar('div', { classe: 'nomes' });
  const conteudo = criar('div');

  function desenhar() {
    pessoas.replaceChildren(...[['todas', 'Todas', null], ...donos.map((p) => [p.id, p.id === casa.eu?.id ? 'Minhas' : p.nome, p])].map(([valor, nome, p]) => {
      const b = botao(nome, () => { deQuem = valor; desenhar(); });
      if (p) b.prepend(criarAvatar(p, 'mini'));
      b.setAttribute('aria-pressed', String(deQuem === valor));
      return b;
    }));
    const listas = casa.listas.filter((l) => deQuem === 'todas' || l.dono === deQuem).sort((a, b) => b.usadaEm - a.usadaEm);
    const lista = listas.find((l) => l.id === escolhida) ?? listas[0];
    nomes.replaceChildren(...listas.map((l) => {
      const b = criar('button', {}, criar('b', { texto: l.nome }),
        criar('small', {}, criarAvatar(perfilDe(l.dono), 'mini'), plural(l.itens.length, 'título', 'títulos')));
      b.setAttribute('aria-pressed', String(l === lista));
      b.setAttribute('aria-label', `${l.nome}, ${plural(l.itens.length, 'título', 'títulos')}, criada por ${perfilDe(l.dono)?.nome ?? 'alguém'}`);
      b.addEventListener('click', () => { escolhida = l.id; desenhar(); });
      return b;
    }));
    const dono = perfilDe(lista.dono);
    conteudo.replaceChildren(
      criar('div', { classe: 'topo sobre-lista' }, criar('p', {}, `Criada por ${dono?.nome ?? 'alguém'}`),
        botao('', () => abrirOpcoes(lista, () => telaListas(area)), { simbolo: 'opcoes', classe: 'redondo limpo', rotulo: `Opções da lista ${lista.nome}` })),
      lista.itens.length ? criar('div', { classe: 'grade' }, ...lista.itens.map((item) => {
        const el = cartao(item);
        const quem = perfilDe(item.por);
        const foto = criarAvatar(quem, 'mini');
        foto.title = `Adicionado por ${quem?.nome ?? 'alguém'}`;
        foto.setAttribute(foto.tagName === 'IMG' ? 'alt' : 'aria-label', foto.title);
        el.firstElementChild.append(foto);
        if (item.visto) {
          el.classList.add('visto');
          el.firstElementChild.append(criar('span', { classe: 'selo', rotulo: 'Já vimos' }, icone('certo')));
        }
        return el;
      })) : criar('div', { classe: 'nada' }, criar('p', { texto: 'Lista vazia.' }), criar('a', { classe: 'botao', href: '#/buscar', texto: 'Buscar títulos' })));
  }
  desenhar();
  area.replaceChildren(topo, ...(donos.length > 1 ? [pessoas] : []), nomes, conteudo);
}

/** Arrumar, renomear e apagar. */
function abrirOpcoes(lista, aoFechar) {
  const minha = lista.dono === casa.eu?.id;
  const itens = criar('ul', { classe: 'itens' });

  async function mudar(item, corpo) {
    try {
      await enviar('lista/item', { lista: lista.id, tipo: item.tipo, id: item.id, ...corpo });
      await carregarPessoas();
      lista.itens = casa.listas.find((l) => l.id === lista.id)?.itens ?? [];
    } catch (erro) {
      recado(erro.message, true);
    }
    desenhar();
  }

  async function apagar() {
    if (!confirm(`Apagar a lista "${lista.nome}"?`)) return;
    try {
      await enviar('lista/apagar', { id: lista.id, perfil: casa.eu.id });
      fechar();
      const desfazer = async () => {
        try {
          await enviar('lista/restaurar', { id: lista.id, perfil: casa.eu.id });
          escolhida = lista.id;
          aoFechar();
        } catch (erro) { recado(erro.message, true); }
      };
      recado('Lista apagada.', false, false, { texto: 'Desfazer', fazer: desfazer });
    } catch (erro) {
      recado(erro.message, true);
    }
  }

  const desenhar = () => itens.replaceChildren(...lista.itens.map((item, n) => {
    const visto = botao('', () => mudar(item, { visto: !item.visto }), { simbolo: 'certo', classe: 'redondo', rotulo: `Já vimos ${item.titulo}` });
    visto.setAttribute('aria-pressed', String(item.visto));
    const sobe = botao('', () => mudar(item, { passo: -1 }), { simbolo: 'sobe', classe: 'redondo limpo', rotulo: `Subir ${item.titulo}` });
    sobe.disabled = n === 0;
    return criar('li', {}, criarPoster(item, 92), criar('span', {}, criar('b', { texto: item.titulo }),
      criar('small', { texto: [nomeDoTipo(item.tipo), item.ano].filter(Boolean).join(' · ') })),
    sobe, visto, botao('', () => mudar(item, { dentro: false }), { simbolo: 'fechar', classe: 'redondo limpo', rotulo: `Tirar ${item.titulo} da lista` }));
  }));
  desenhar();

  const acoes = minha ? [criar('div', { classe: 'dupla' },
    botao('Renomear', () => pedirNome('Renomear lista', lista.nome, async (nome) => {
      await enviar('lista', { id: lista.id, nome, perfil: casa.eu.id });
      fechar();
    })), botao('Apagar', apagar))] : [];
  const { janela, fechar } = abrirJanela(lista.nome, ...acoes, itens);
  janela.addEventListener('close', aoFechar);
}
