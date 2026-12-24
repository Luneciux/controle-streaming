import { botao as fazerBotao, criar, criarPoster, enviar, icone, noStreaming, pedir, recado } from './base.js';
import { cartao, salvarEmLista } from './listas.js';
import { casa } from './perfis.js';
import { assistir } from './player.js';

const OFERTAS = { subscription: 'assinatura', free: 'grátis', addon: 'canal adicional', rent: 'aluguel', buy: 'compra' };

/** estado.salvo diz se os links já foram consultados. O primeiro Reproduzir de um título gasta 1 consulta. */
function botaoReproduzir({ id, nome, achado }, pedido, descricao, estado, titulo) {
  const botao = criar('button', { classe: 'principal' }, icone('play'), criar('span', { texto: `Reproduzir ${noStreaming(nome)}` }));
  botao.setAttribute('aria-label', `${botao.textContent}: ${descricao}`);
  botao.addEventListener('click', async () => {
    if (estado.ocupado) return;
    estado.ocupado = true;
    botao.disabled = true;
    const primeira = !estado.salvo && !achado;
    recado(primeira ? 'Procurando o link…' : 'Abrindo no notebook…', false, true);
    try {
      const { proprio } = await enviar('open', { ...pedido, service: id, perfil: casa.eu?.id });
      assistir({ ...pedido, servico: id, titulo: titulo.titulo, poster: titulo.poster, nomeEpisodio: pedido.episodio ? descricao : null }, proprio ? 'Enviado para o notebook.' : 'Sem link certo deste episódio. Abri a página da série no notebook; escolha por lá.');
    } catch (erro) {
      recado(erro.message, true);
    } finally {
      estado.ocupado = false;
      botao.disabled = false;
    }
    if (primeira) { // agora há resposta salva: detalha a tela, sem gastar
      estado.recarregar();
    }
  });
  return botao;
}

function listarOfertas(ofertas) {
  const textos = new Set(ofertas.map((o) => `${o.nome}: ${o.canal ? `canal ${o.canal}` : OFERTAS[o.oferta] ?? o.oferta}`));
  return criar('ul', {}, ...[...textos].map((texto) => criar('li', { texto })));
}

/** As duas fontes às vezes discordam. Sem link direto, abre a busca do próprio streaming. */
function botaoBuscar({ id, nome }, titulo) {
  const botao = criar('button', { type: 'button', texto: `Procurar ${noStreaming(nome)}` });
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    recado('Abrindo no notebook…', false, true);
    try {
      const { comTitulo, extensao } = await enviar('buscar', { tipo: titulo.tipo, id: titulo.id, service: id, perfil: casa.eu?.id });
      assistir({ tipo: titulo.tipo, id: titulo.id, servico: id, titulo: titulo.titulo, poster: titulo.poster },
        extensao ? `Procurando ${noStreaming(nome)}…` : comTitulo ? 'Abri a busca no notebook. Escolha o título por lá.' : `Abri o streaming no notebook. Procure "${titulo.titulo}" por lá.`);
    } catch (erro) {
      recado(erro.message, true);
    } finally {
      botao.disabled = false;
    }
  });
  return botao;
}

/** Apaga o link que a busca achou errado. */
function botaoNaoEra({ id, nome }, titulo, estado) {
  const botao = criar('button', { type: 'button', texto: `Não era este título (${nome})` });
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    try {
      await enviar('esquecer', { tipo: titulo.tipo, id: titulo.id, service: id });
      recado('Link apagado.');
    } catch (erro) {
      recado(erro.message, true);
    }
    estado.recarregar();
  });
  return botao;
}

function botaoConsultar(titulo, estado) {
  const botao = criar('button', { type: 'button', texto: 'Procurar nos meus streamings (gasta 1 consulta)' });
  botao.addEventListener('click', async () => {
    botao.disabled = true;
    recado('Procurando o link…', false, true);
    try {
      await enviar('links', { tipo: titulo.tipo, id: titulo.id });
      recado('');
    } catch (erro) {
      recado(erro.message, true);
    }
    estado.recarregar();
  });
  return botao;
}

/** Sem consulta salva, vale o que o catálogo informa. */
async function mostrarOnde(area, titulo, atual, estado) {
  let onde = { salvo: false };
  try {
    onde = await pedir(`onde/${titulo.tipo}/${titulo.id}`);
  } catch { /* o catálogo já basta para mostrar a tela */ }
  if (!atual()) return;
  estado.salvo = onde.salvo;
  const { outros } = onde.salvo ? onde : titulo;
  const achados = onde.achados ?? [];
  const reproduzir = [...(onde.salvo ? onde : titulo).reproduzir.filter((s) => !achados.some((a) => a.id === s.id)), ...achados];
  const partes = [];
  // O catálogo diz que está no streaming, mas a fonte de links não tem o link direto.
  const semLink = titulo.reproduzir.filter((s) => !reproduzir.some((r) => r.id === s.id));
  if (reproduzir.length) {
    partes.push(criar('div', { classe: 'reproduzir' },
      ...reproduzir.map((s) => botaoReproduzir(s, { tipo: titulo.tipo, id: titulo.id }, titulo.titulo, estado, titulo))));
  }
  for (const s of achados) partes.push(botaoNaoEra(s, titulo, estado));
  if (semLink.length) {
    partes.push(criar('p', { texto: `Sem link direto: ${semLink.map((s) => s.nome).join(', ')}. Dá para procurar por lá.` }),
      ...semLink.map((s) => botaoBuscar(s, titulo)));
  }
  if (!reproduzir.length && !semLink.length) {
    partes.push(criar('p', { texto: 'Não está incluído em nenhum dos seus streamings, segundo as fontes.' }));
    if (!onde.salvo) partes.push(botaoConsultar(titulo, estado));
  }
  if (onde.podeAtualizar) {
    const botao = criar('button', { type: 'button', texto: 'Não abriu? Atualizar link (gasta 1 consulta)' });
    botao.addEventListener('click', async () => {
      botao.disabled = true;
      recado('Procurando o link…', false, true);
      try {
        await enviar('atualizar', { tipo: titulo.tipo, id: titulo.id });
        recado('Link atualizado. Toque em Reproduzir de novo.');
      } catch (erro) {
        recado(erro.message, true);
      }
      estado.recarregar();
    });
    partes.push(botao);
  }
  if (outros.length) partes.push(criar('details', {}, criar('summary', { texto: 'Outras opções no Brasil' }), listarOfertas(outros)));
  area.replaceChildren(...partes);
}

function mostrarTemporadas(area, titulo, atual, estado) {
  const lista = criar('div');
  const escolha = criar('select', {}, ...titulo.temporadas.map((t) => criar('option', { value: t.numero, texto: t.nome })));
  escolha.setAttribute('aria-label', 'Temporada');
  const primeira = titulo.temporadas.find((t) => t.numero === 1) ?? titulo.temporadas[0];
  escolha.value = primeira.numero;

  async function carregar(semAviso) {
    const temporada = Number(escolha.value);
    const vale = () => atual() && Number(escolha.value) === temporada;
    if (!semAviso) lista.replaceChildren(criar('p', { texto: 'Carregando episódios…' }));
    try {
      const episodios = await pedir(`temporada/${titulo.id}/${temporada}`);
      if (!vale()) return;
      if (!episodios.length) return lista.replaceChildren(criar('p', { texto: 'Nenhum episódio cadastrado.' }));
      lista.replaceChildren(...episodios.map((e) => {
        const nome = `${e.numero}. ${e.nome}`;
        const reproduzir = e.reproduzir ?? titulo.reproduzir;
        const pedido = { tipo: 'tv', id: titulo.id, temporada, episodio: e.numero };
        const el = criar('div', { classe: 'episodio' }, criar('p', { texto: nome }),
          criar('div', { classe: 'reproduzir' }, ...reproduzir.map((s) => botaoReproduzir(s, pedido, nome, estado, titulo))));
        const semLink = reproduzir.filter((s) => s.proprio === false).map((s) => s.nome);
        if (semLink.length) el.append(criar('small', { texto: `Sem link direto do episódio (${semLink.join(', ')}): o botão abre a página da série.` }));
        return el;
      }));
    } catch (erro) {
      if (vale()) lista.replaceChildren(criar('p', { classe: 'erro', texto: erro.message }));
    }
  }

  escolha.addEventListener('change', () => carregar());
  area.replaceChildren(criar('h2', { texto: 'Episódios' }), escolha, lista);
  carregar();
  return () => carregar(true);
}

let vezTitulo = 0;
/** Quem sai da tela descarta as respostas que ainda vão chegar. */
export const sairDoTitulo = () => { vezTitulo += 1; };

function duracao(minutos) {
  const h = Math.floor(minutos / 60);
  return [h && `${h} h`, minutos % 60 && `${minutos % 60} min`].filter(Boolean).join(' ');
}

/** Gênero, nota, ano, duração e idade em uma linha. */
export function linhaDeDados(titulo) {
  return criar('p', { classe: 'dados' }, ...[
    titulo.classificacao && criar('span', { classe: `idade i${titulo.classificacao}`, texto: titulo.classificacao, rotulo: titulo.classificacao === 'L' ? 'Livre' : `${titulo.classificacao} anos` }),
    titulo.nota && criar('span', { classe: 'nota' }, icone('estrela'), titulo.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })),
    titulo.ano && criar('span', { texto: titulo.ano }),
    titulo.duracao && criar('span', { texto: duracao(titulo.duracao) }),
    titulo.generos?.length && criar('span', { texto: titulo.generos.slice(0, 3).join(', ') }),
  ].filter(Boolean));
}

export function imagemDeFundo(titulo) {
  if (!titulo.fundo) return criar('div', { classe: 'fundo' });
  const img = criar('img', { alt: '', decoding: 'async' });
  img.src = `https://image.tmdb.org/t/p/${innerWidth > 780 ? 'w1280' : 'w780'}${titulo.fundo}`;
  return criar('div', { classe: 'fundo' }, img);
}

export async function abrirTitulo(area, tipo, id) {
  const vez = ++vezTitulo;
  const atual = () => vez === vezTitulo;
  area.replaceChildren(criar('div', { classe: 'fundo' }), criar('p', { texto: 'Carregando…' }));
  try {
    const titulo = await pedir(`titulo/${tipo}/${id}`);
    if (!atual()) return;
    const onde = criar('div');
    const episodios = criar('div');
    const parecidos = criar('div');
    const sinopse = criar('p', { classe: 'sinopse', texto: titulo.sinopse || 'Sem sinopse em português.' });
    sinopse.addEventListener('click', () => sinopse.classList.toggle('inteira'));
    area.replaceChildren(
      imagemDeFundo(titulo),
      criar('div', { classe: 'ficha' }, criarPoster(titulo, 342),
        criar('div', {}, criar('h1', { texto: titulo.titulo }), linhaDeDados(titulo),
          sinopse, onde,
          fazerBotao('Adicionar à lista', () => salvarEmLista(titulo), { simbolo: 'mais', classe: 'cheio' }))),
      episodios, parecidos,
    );
    pedir(`parecidos/${tipo}/${id}`).then((itens) => {
      if (!atual() || !itens.length) return;
      parecidos.replaceChildren(criar('h2', { texto: 'Parecidos, nos seus streamings' }), criar('div', { classe: 'fila' }, ...itens.map((i) => cartao(i))));
    }, () => {});
    const estado = { salvo: false, ocupado: false, recarregar: () => {} };
    let recarregarEpisodios = () => {};
    estado.recarregar = () => {
      if (!atual()) return;
      mostrarOnde(onde, titulo, atual, estado);
      recarregarEpisodios();
    };
    await mostrarOnde(onde, titulo, atual, estado);
    if (atual() && titulo.temporadas.length) recarregarEpisodios = mostrarTemporadas(episodios, titulo, atual, estado);
  } catch (erro) {
    if (atual()) area.replaceChildren(criar('p', { classe: 'erro solto', texto: erro.message }));
  }
}
