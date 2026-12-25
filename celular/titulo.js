import { botao as fazerBotao, criar, criarAvatar, criarPoster, criarQuadro, enderecoDaImagem, enviar, icone, noStreaming, pedir, recado } from './base.js';
import { abrirDispositivo, aoMudarConexao, conexao } from './conexao.js';
import { cartao, salvarEmLista, situacaoNasListas } from './listas.js';
import { carregarPessoas, casa } from './perfis.js';
import { assistir } from './player.js';

const OFERTAS = { subscription: 'assinatura', free: 'grátis', addon: 'canal adicional', rent: 'aluguel', buy: 'compra' };

/** estado.salvo diz se os links já foram consultados. O primeiro Reproduzir de um título gasta 1 consulta. */
function botaoReproduzir({ id, nome, achado }, pedido, descricao, estado, titulo, curto) {
  const texto = `Assistir ${noStreaming(nome)}`;
  const botao = curto === 'icone' ? criar('button', { classe: 'redondo' }, icone('play'))
    : criar('button', { classe: curto ? '' : 'principal cheio' }, icone('play'), criar('span', { texto: curto ? nome : texto }));
  botao.setAttribute('aria-label', `${texto}: ${descricao}`);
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

/** Com o notebook desligado: onde assistir, segundo o catálogo. */
function ondeSemNotebook(titulo) {
  const nomes = titulo.reproduzir.map((s) => s.nome);
  return [
    criar('p', { texto: nomes.length ? `Está ${new Intl.ListFormat('pt-BR').format(nomes.map(noStreaming))}.` : 'Não está incluído em nenhum dos seus streamings, segundo o catálogo.' }),
    ...(nomes.length ? [fazerBotao('Ligue o notebook para assistir', abrirDispositivo, { simbolo: 'notebook' })] : []),
    ...(titulo.outros.length ? [criar('details', {}, criar('summary', { texto: 'Outras opções no Brasil' }), listarOfertas(titulo.outros))] : []),
  ];
}

/** Sem consulta salva, vale o que o catálogo informa. */
async function mostrarOnde(area, titulo, atual, estado) {
  if (!conexao.ligado) return area.replaceChildren(...ondeSemNotebook(titulo));
  let onde = { salvo: false };
  try {
    onde = await pedir(`onde/${titulo.tipo}/${titulo.id}`);
  } catch { /* o catálogo já basta para mostrar a tela */ }
  if (!atual()) return;
  estado.salvo = onde.salvo;
  if (!conexao.ligado) return; // desligou no meio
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
        recado('Link atualizado. Toque em Assistir de novo.');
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
  const lista = criar('div', { classe: 'episodios' });
  let temporadaAtual = (titulo.temporadas.find((t) => t.numero === 1) ?? titulo.temporadas[0]).numero;
  const escolha = criar('div', { classe: 'pilulas', role: 'group', rotulo: 'Temporada' }, ...titulo.temporadas.map((t) => {
    const b = fazerBotao(t.numero === 0 ? 'Especiais' : `Temporada ${t.numero}`, () => {
      temporadaAtual = t.numero;
      marcar();
      carregar();
    });
    b.dataset.numero = t.numero;
    return b;
  }));
  const marcar = () => { for (const b of escolha.children) b.setAttribute('aria-pressed', String(Number(b.dataset.numero) === temporadaAtual)); };
  marcar();

  async function carregar(semAviso) {
    const temporada = temporadaAtual;
    const vale = () => atual() && temporadaAtual === temporada;
    if (!semAviso) lista.replaceChildren(criar('p', { texto: 'Carregando episódios…' }));
    try {
      const episodios = await pedir(`temporada/${titulo.id}/${temporada}`);
      if (!vale()) return;
      if (!episodios.length) return lista.replaceChildren(criar('p', { texto: 'Nenhum episódio cadastrado.' }));
      lista.replaceChildren(...episodios.map((e) => {
        const nome = `${e.numero}. ${e.nome}`;
        const reproduzir = conexao.ligado ? e.reproduzir ?? titulo.reproduzir : [];
        const pedido = { tipo: 'tv', id: titulo.id, temporada, episodio: e.numero };
        const botoes = reproduzir.map((s) => botaoReproduzir(s, pedido, nome, estado, titulo, reproduzir.length > 1 ? 'nome' : 'icone'));
        const el = criar('div', { classe: 'episodio' }, criarQuadro(e.imagem),
          criar('div', {}, criar('b', { texto: nome }), e.duracao && criar('small', { texto: `${e.duracao} min` })),
          criar('div', { classe: botoes.length > 1 ? 'varios' : '' }, ...botoes));
        const semLink = reproduzir.filter((s) => s.proprio === false).map((s) => s.nome);
        if (semLink.length) el.append(criar('small', { texto: `Sem link direto do episódio (${semLink.join(', ')}): o botão abre a página da série.` }));
        return el;
      }));
    } catch (erro) {
      if (vale()) lista.replaceChildren(criar('p', { classe: 'erro', texto: erro.message }));
    }
  }

  area.replaceChildren(criar('h2', { texto: 'Episódios' }), escolha, lista);
  carregar();
  return () => carregar(true);
}

let vezTitulo = 0;
/** Quem sai da tela descarta as respostas que ainda vão chegar. */
export const sairDoTitulo = () => { vezTitulo += 1; };

let aoMudar = () => {};
aoMudarConexao(() => aoMudar());

function duracao(minutos) {
  const h = Math.floor(minutos / 60);
  return [h && `${h} h`, minutos % 60 && `${minutos % 60} min`].filter(Boolean).join(' ');
}

/** Ano, duração, idade, nota e gêneros em uma linha. */
export function linhaDeDados(titulo) {
  return criar('p', { classe: 'dados' }, ...[
    titulo.classificacao && criar('span', { classe: 'idade', texto: titulo.classificacao, rotulo: titulo.classificacao === 'L' ? 'Livre' : `${titulo.classificacao} anos` }),
    titulo.ano && criar('span', { texto: titulo.ano }),
    titulo.duracao && criar('span', { texto: duracao(titulo.duracao) }),
    titulo.nota && criar('span', { classe: 'nota' }, icone('estrela'), titulo.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })),
    titulo.generos?.length && criar('span', { texto: titulo.generos.slice(0, 2).join(', ') }),
  ].filter(Boolean));
}

function imagemDeFundo(titulo) {
  if (!titulo.fundo) return criar('div', { classe: 'fundo' });
  const img = criar('img', { alt: '', decoding: 'async' });
  img.src = enderecoDaImagem(titulo.fundo, innerWidth > 780 ? 1280 : 780);
  return criar('div', { classe: 'fundo' }, img);
}

/** Ícones de lista e de já visto. "Já vimos" vale para as listas em que o título está. */
function acoesDoTitulo(titulo) {
  const area = criar('div', { classe: 'icones' });
  function desenhar() {
    const { salvo, visto, itens } = situacaoNasListas(titulo);
    const lista = fazerBotao(salvo ? 'Na lista' : 'Minha lista', () => salvarEmLista(titulo, desenhar), { simbolo: salvo ? 'listas' : 'mais' });
    lista.setAttribute('aria-pressed', String(salvo));
    const marcar = fazerBotao('Já vimos', async () => {
      try {
        await Promise.all(itens.map((i) => enviar('lista/item', { lista: i.lista, tipo: titulo.tipo, id: titulo.id, visto: !visto })));
        await carregarPessoas();
        desenhar();
      } catch (erro) {
        recado(erro.message, true);
      }
    }, { simbolo: 'certo' });
    marcar.setAttribute('aria-pressed', String(visto));
    area.replaceChildren(lista, ...(salvo ? [marcar] : []));
  }
  desenhar();
  return area;
}

function criarSinopse(texto) {
  const p = criar('p', { classe: 'sinopse', texto: texto || 'Sem sinopse em português.' });
  if (texto.length < 170) return p;
  p.classList.add('curta');
  const mais = fazerBotao('Ler mais', () => {
    p.classList.remove('curta');
    mais.remove();
  }, { classe: 'texto' });
  return criar('div', {}, p, mais);
}

const secao = (nome, ...filhos) => criar('section', {}, criar('h2', { texto: nome }), ...filhos);

export async function abrirTitulo(area, tipo, id) {
  const vez = ++vezTitulo;
  const atual = () => vez === vezTitulo;
  const voltar = fazerBotao('', () => { if (history.length > 1) history.back(); else location.hash = '#/'; }, { simbolo: 'voltar', classe: 'redondo voltar-titulo', rotulo: 'Voltar' });
  area.replaceChildren(criar('div', { classe: 'fundo' }), voltar);
  try {
    const [titulo] = await Promise.all([pedir(`titulo/${tipo}/${id}`), carregarPessoas().catch(() => {})]);
    if (!atual()) return;
    const onde = criar('div', { classe: 'onde' });
    const episodios = criar('div');
    const parecidos = criar('div');
    area.replaceChildren(
      imagemDeFundo(titulo), voltar,
      criar('div', { classe: 'ficha' }, criarPoster(titulo, 342),
        criar('div', {}, criar('h1', { texto: titulo.titulo }), linhaDeDados(titulo), onde, acoesDoTitulo(titulo), criarSinopse(titulo.sinopse))),
      episodios,
      titulo.elenco.length ? secao('Elenco', criar('div', { classe: 'fila elenco' }, ...titulo.elenco.map((p) => criar('div', {},
        criarAvatar({ nome: p.nome, avatar: p.foto }), criar('b', { texto: p.nome }), criar('small', { texto: p.personagem }))))) : '',
      parecidos,
    );
    pedir(`parecidos/${tipo}/${id}`).then((itens) => {
      if (atual() && itens.length) parecidos.replaceChildren(secao('Parecidos', criar('div', { classe: 'fila' }, ...itens.map((i) => cartao(i)))));
    }, () => {});
    const estado = { salvo: false, ocupado: false, recarregar: () => {} };
    let recarregarEpisodios = () => {};
    aoMudar = () => estado.recarregar();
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
