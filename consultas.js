/**
 * Consultas do catálogo e das pessoas, com os parâmetros conferidos. Respondem no notebook
 * e também no celular em modo offline: nada aqui pode depender do Node.
 */
import { IDADES, PAISES, TEMAS } from './catalogo.js';
import { ErroHttp, numero, streamingValido, tipoValido } from './comum.js';

const VISTO = 0.95; // daqui em diante, são os créditos

/** Filtros da tela Explorar. Tudo é número ou item de uma lista fixa. */
function lerFiltros(busca) {
  const deLista = (nome, opcoes) => {
    const valor = busca.get(nome);
    if (!valor) return undefined;
    if (!opcoes.includes(valor)) throw new ErroHttp(400, `Valor inválido: ${nome}.`);
    return valor;
  };
  const deNumero = (nome, limites) => (busca.get(nome) ? numero(busca.get(nome), nome, limites) : undefined);
  const generos = (busca.get('generos') || '').split(',').filter(Boolean).map((g) => numero(g, 'gênero'));
  if (generos.length > 5) throw new ErroHttp(400, 'Escolha até 5 gêneros.');
  return {
    generos,
    tema: deLista('tema', Object.keys(TEMAS)),
    idade: deLista('idade', IDADES),
    pais: deLista('pais', PAISES),
    ordem: deLista('ordem', ['populares', 'nota', 'novos']),
    de: deNumero('de', { min: 1900, max: 2100 }),
    ate: deNumero('ate', { min: 1900, max: 2100 }),
    nota: deNumero('nota', { max: 9 }),
    duracao: deNumero('duracao', { max: 600 }),
  };
}

export function criarConsultas({ catalogo, pessoas }) {
  /** Tela inicial de um perfil: continuar e recomendações. As outras fileiras o celular pede sozinho. */
  async function telaInicial(perfil) {
    const { perfis, listas } = await pessoas.tudo();
    const chave = (i) => `${i.tipo}-${i.id}`;
    const historicos = new Map(await Promise.all(perfis.map(async (p) => [p.id, await pessoas.historico(p.id)])));
    const evitar = new Set([...(historicos.get(perfil) ?? []), ...listas.flatMap((l) => l.itens)].map(chave));

    /** O que a pessoa salvou ou abriu, do mais recente para o mais antigo. */
    const gostosDe = (id) => {
      const salvos = listas.flatMap((l) => l.itens.filter((i) => i.por === id)).map((i) => ({ ...i, salvou: true }));
      const abertos = (historicos.get(id) ?? []).map((i) => ({ ...i, salvou: false }));
      return [...new Map([...abertos, ...salvos].sort((x, y) => y.em - x.em).map((i) => [chave(i), i])).values()];
    };
    const meus = gostosDe(perfil).slice(0, 6);
    // Intercala os gostos de cada um, para nenhum dominar.
    const deCadaUm = perfis.map((p) => gostosDe(p.id).slice(0, 3)).filter((g) => g.length);
    const juntos = deCadaUm.length > 1 ? [0, 1, 2].flatMap((n) => deCadaUm.map((g) => g[n]).filter(Boolean)) : [];
    const todos = new Set([...evitar, ...[...historicos.values()].flat().map(chave)]);
    const [praVoce, paraJuntos] = await Promise.all([
      meus.length ? catalogo.recomendar(meus, evitar) : [],
      juntos.length ? catalogo.recomendar(juntos, todos) : [],
    ]);
    const parados = (historicos.get(perfil) ?? []).filter(({ progresso: p }) => !p || p.tempo / p.duracao < VISTO);
    return { continuar: parados.slice(0, 10), praVoce, juntos: paraJuntos.map(({ porque, ...item }) => item) };
  }

  /** Devolve null quando o caminho não é daqui. */
  return async function consultar(caminho, busca) {
    const pagina = () => numero(busca.get('pagina') ?? '1', 'página', { max: 500 });
    if (caminho === 'populares') {
      const streaming = busca.get('streaming');
      return catalogo.populares({
        tipo: tipoValido(busca.get('tipo')),
        streaming: streaming ? streamingValido(streaming) : null,
        pagina: pagina(),
        ...lerFiltros(busca),
      });
    }
    if (caminho === 'filtros') {
      return {
        generos: await catalogo.generos(tipoValido(busca.get('tipo'))),
        temas: Object.entries(TEMAS).map(([id, [nome]]) => ({ id, nome })),
      };
    }
    if (caminho === 'logos') return catalogo.logos();
    if (caminho === 'inicio') return telaInicial(busca.get('perfil') ?? '');
    if (caminho === 'streamings') {
      const alvos = (busca.get('titulos') ?? '').split(',').slice(0, 40).map((t) => {
        const [tipo, id] = t.split('-');
        return { tipo: tipoValido(tipo), id: numero(id, 'id') };
      });
      return catalogo.streamingsDe(alvos);
    }
    if (caminho === 'pessoas') return pessoas.tudo();
    if (caminho === 'avatares') return catalogo.avatares((busca.get('q') ?? '').trim().slice(0, 100));
    if (caminho === 'busca') {
      const texto = (busca.get('q') ?? '').trim();
      if (!texto || texto.length > 100) throw new ErroHttp(400, 'Escreva o nome de um filme ou série.');
      return catalogo.procurar({ texto, pagina: pagina() });
    }

    const [recurso, a, b, ...resto] = caminho.split('/');
    if (resto.length || b === undefined) return null;
    if (recurso === 'parecidos') return catalogo.parecidos({ tipo: tipoValido(a), id: numero(b, 'id') });
    if (recurso === 'titulo') return catalogo.titulo({ tipo: tipoValido(a), id: numero(b, 'id') });
    return null;
  };
}
