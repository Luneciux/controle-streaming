import { abrirJanela, botao, criar, criarAvatar, criarPoster, enviar, nomeDoTipo, plural, recado } from './base.js';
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
export async function salvarEmLista(titulo) {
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
  abrirJanela('Adicionar à lista', criar('p', { texto: titulo.titulo }), area,
    botao('Nova lista', () => pedirNome('Nova lista', '', async (nome) => {
      const lista = await enviar('lista', { nome, perfil: casa.eu.id });
      await enviar('lista/item', { lista: lista.id, perfil: casa.eu.id, tipo: titulo.tipo, id: titulo.id, dentro: true });
      await carregarPessoas();
      desenhar();
    }), { simbolo: 'mais', classe: 'cheio' }));
}

/** Pôster com botão de adicionar. Usado em todas as fileiras e grades. */
export function cartao(item, legenda) {
  const link = criar('a', { href: `#/${item.tipo}/${item.id}` }, criarPoster(item), criar('b', { texto: item.titulo }), legenda && criar('small', { texto: legenda }));
  return criar('div', { classe: 'cartao' }, link,
    botao('', () => salvarEmLista(item), { simbolo: 'mais', classe: 'redondo', rotulo: `Adicionar ${item.titulo} à lista` }));
}

/* ---------- Tela das listas, em blocos ---------- */

/** O bloco maior é a lista usada por último. O resto se encaixa sem deixar buraco. */
function tamanhos(total) {
  const saida = ['grande'];
  while (saida.length < total) {
    const faltam = total - saida.length;
    saida.push(...(faltam >= 4 ? ['alto', '', '', 'largo'] : [[], ['largo'], ['', ''], ['alto', '', '']][faltam]));
  }
  return saida;
}

let deQuem = 'todas';

export async function telaListas(area) {
  await carregarPessoas();
  const nova = () => temPerfil() && pedirNome('Nova lista', '', async (nome) => {
    const { id } = await enviar('lista', { nome, perfil: casa.eu.id });
    location.hash = `#/lista/${id}`;
  });
  const topo = criar('div', { classe: 'topo' }, criar('h1', { texto: 'Listas' }), botao('Nova lista', nova, { simbolo: 'mais', classe: 'principal' }));
  if (!casa.listas.length) {
    return area.replaceChildren(topo, criar('div', { classe: 'nada' }, criar('p', { texto: 'Nenhuma lista ainda. Crie a primeira com os filmes que vocês querem ver.' })));
  }

  const donos = casa.perfis.filter((p) => casa.listas.some((l) => l.dono === p.id));
  if (deQuem !== 'todas' && !donos.some((p) => p.id === deQuem)) deQuem = 'todas';
  const blocos = criar('div', { classe: 'bento' });
  const fichas = criar('div', { classe: 'fichas' });
  function desenhar() {
    fichas.replaceChildren(...[['todas', 'Todas', null], ...donos.map((p) => [p.id, p.id === casa.eu?.id ? 'Minhas' : p.nome, p])].map(([id, nome, p]) => {
      const b = botao(nome, () => { deQuem = id; desenhar(); });
      if (p) b.prepend(criarAvatar(p, 'mini'));
      b.setAttribute('aria-pressed', String(deQuem === id));
      return b;
    }));
    const listas = casa.listas.filter((l) => deQuem === 'todas' || l.dono === deQuem).sort((a, b) => b.usadaEm - a.usadaEm);
    const medidas = tamanhos(listas.length);
    blocos.replaceChildren(...listas.map((l, n) => {
      // Quantos pôsteres e em quantas colunas, sem deixar espaço vazio na colagem.
      const tem = l.itens.length;
      const medida = medidas[n];
      const quantos = medida === 'grande' ? (tem >= 6 ? 6 : Math.min(tem, 3)) : medida === 'alto' ? (tem >= 4 ? 4 : Math.min(tem, 2)) : Math.min(tem, medida ? 4 : 2);
      const colunas = medida === 'alto' ? Math.ceil(quantos / 2) : Math.min(quantos, medida === 'grande' ? 3 : 4);
      const dono = perfilDe(l.dono);
      return criar('a', { classe: `bloco ${medidas[n]}`, href: `#/lista/${l.id}` },
        criar('div', { classe: `colagem c${colunas}` }, ...l.itens.slice(0, quantos).map((i) => criarPoster(i, 185))),
        criar('div', { classe: 'sobre-bloco' }, criar('b', { texto: l.nome }),
          criar('small', {}, criarAvatar(dono, 'mini'), `${dono?.nome ?? ''}, ${plural(l.itens.length, 'título', 'títulos')}`)));
    }));
  }
  desenhar();
  area.replaceChildren(topo, ...(donos.length > 1 ? [fichas] : []), blocos);
}

/* ---------- Uma lista ---------- */

export async function telaLista(area, id) {
  await carregarPessoas();
  const lista = casa.listas.find((l) => l.id === id);
  const voltar = criar('a', { classe: 'voltar', href: '#/listas', texto: 'Listas' });
  if (!lista) return area.replaceChildren(voltar, criar('p', { texto: 'Essa lista não existe mais.' }));
  const dono = perfilDe(lista.dono);
  const minha = dono && dono.id === casa.eu?.id;
  let arrumando = false;

  async function mudar(item, corpo) {
    try {
      await enviar('lista/item', { lista: id, tipo: item.tipo, id: item.id, ...corpo });
      await carregarPessoas();
      Object.assign(lista, casa.listas.find((l) => l.id === id));
    } catch (erro) {
      recado(erro.message, true);
    }
    desenhar();
  }

  async function apagar() {
    if (!confirm(`Apagar a lista "${lista.nome}"?`)) return;
    try {
      await enviar('lista/apagar', { id, perfil: casa.eu.id });
      const desfazer = async () => {
        try {
          await enviar('lista/restaurar', { id, perfil: casa.eu.id });
          location.hash = `#/lista/${id}`;
        } catch (erro) { recado(erro.message, true); }
      };
      location.hash = '#/listas';
      setTimeout(() => recado('Lista apagada.', false, false, { texto: 'Desfazer', fazer: desfazer }), 100);
    } catch (erro) {
      recado(erro.message, true);
    }
  }

  const linha = (item, n) => {
    const quem = perfilDe(item.por);
    const visto = botao('', () => mudar(item, { visto: !item.visto }), { simbolo: 'certo', classe: 'redondo', rotulo: `Já vimos ${item.titulo}` });
    visto.setAttribute('aria-pressed', String(item.visto));
    const acoes = arrumando ? [
      botao('', () => mudar(item, { passo: -1 }), { simbolo: 'sobe', classe: 'redondo', rotulo: `Subir ${item.titulo}` }),
      botao('', () => mudar(item, { passo: 1 }), { simbolo: 'desce', classe: 'redondo', rotulo: `Descer ${item.titulo}` }),
      botao('', () => mudar(item, { dentro: false }), { simbolo: 'fechar', classe: 'redondo', rotulo: `Tirar ${item.titulo} da lista` }),
    ] : [visto];
    if (arrumando) {
      acoes[0].disabled = n === 0;
      acoes[1].disabled = n === lista.itens.length - 1;
    }
    return criar('li', { classe: item.visto ? 'visto' : '' },
      criar('a', { href: `#/${item.tipo}/${item.id}` }, criarPoster(item, 185),
        criar('span', {}, criar('b', { texto: item.titulo }), criar('small', { texto: [nomeDoTipo(item.tipo), item.ano, item.visto && 'já vimos'].filter(Boolean).join(', ') }),
          criar('small', {}, criarAvatar(quem, 'mini'), quem?.nome ?? ''))),
      criar('div', { classe: 'acoes' }, ...acoes));
  };

  function desenhar() {
    const botoes = [
      lista.itens.length && botao(arrumando ? 'Pronto' : 'Arrumar', () => { arrumando = !arrumando; desenhar(); }, { simbolo: arrumando ? 'certo' : 'lapis' }),
      minha && botao('Renomear', () => pedirNome('Renomear lista', lista.nome, async (nome) => {
        await enviar('lista', { id, nome, perfil: casa.eu.id });
        lista.nome = nome.trim();
        desenhar();
      })),
      minha && botao('Apagar', apagar),
    ].filter(Boolean);
    area.replaceChildren(voltar, criar('h1', { texto: lista.nome }),
      criar('p', { classe: 'dono' }, criarAvatar(dono, 'mini'), `${dono?.nome ?? ''}, ${plural(lista.itens.length, 'título', 'títulos')}`),
      criar('div', { classe: 'fichas' }, ...botoes),
      lista.itens.length ? criar('ul', { classe: 'itens' }, ...lista.itens.map(linha))
        : criar('div', { classe: 'nada' }, criar('p', { texto: 'Lista vazia.' }), criar('a', { classe: 'botao principal', href: '#/buscar', texto: 'Buscar filmes e séries' })));
  }
  desenhar();
}
