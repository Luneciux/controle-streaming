import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './extensao/regras.js';
import { ErroHttp, validarLink } from './comum.js';

/**
 * Monta o endereço oficial a partir do que a extensão achou. Só o código do
 * título é aproveitado, então o endereço recebido nunca é aberto como veio.
 */
export function montarLink(servico, href, tipo) {
  const pagina = typeof href === 'string' && href.length < 2000 ? lerPaginaDeTitulo(servico, href) : null;
  if (!pagina || (pagina.tipo && pagina.tipo !== tipo)) throw new ErroHttp(400, 'Isso não é a página de um título.');
  const { id, forma } = pagina;
  const link = validarLink({
    netflix: `https://www.netflix.com/${tipo === 'movie' ? 'watch' : 'title'}/${id}`,
    prime: `https://www.primevideo.com/detail/${id}${tipo === 'movie' ? '?autoplay=1' : ''}`,
    hbo: `https://play.hbomax.com/${forma}/${id}`,
    disney: `https://www.disneyplus.com/browse/entity-${id}`,
  }[servico]);
  // HBO Max e Disney+ abrem a página do filme, e falta apertar o botão de assistir.
  return { link, alvo: tipo === 'movie' ? paginaSemPlay(servico, link) : null };
}

/** O código do filme, se o link abre a página dele na HBO Max ou no Disney+, onde falta apertar o play. */
export const paginaSemPlay = (servico, link) =>
  (servico === 'hbo' || servico === 'disney' ? lerPaginaDeTitulo(servico, link)?.id ?? null : null);

/** Filme cujo link é só a página do título: na Netflix e no Prime Video há um endereço que já abre o vídeo. */
export function linkDoFilme(servico, link) {
  const url = new URL(link);
  if (servico === 'netflix' && /\/title\/\d+\/?$/.test(url.pathname)) return montarLink(servico, link, 'movie').link;
  if (servico !== 'prime' || !/\/detail(\/|$)/.test(url.pathname)) return link;
  const gti = url.searchParams.get('gti');
  if (gti) return validarLink(`https://www.primevideo.com/detail/${encodeURIComponent(gti)}?autoplay=1`);
  url.searchParams.set('autoplay', '1');
  return validarLink(url.href);
}

/** Links achados pela extensão, por título: { "movie-1": { hbo: { link, alvo } } }. */
export function criarAchados({ arquivo = fileURLToPath(new URL('./dados/achados.json', import.meta.url)) } = {}) {
  let fila = Promise.resolve();
  const ler = () => readFile(arquivo, 'utf8').then(JSON.parse).catch(() => ({}));

  function mudar(fazer) {
    const vez = fila.then(async () => {
      const todos = await ler();
      fazer(todos);
      await mkdir(path.dirname(arquivo), { recursive: true });
      await writeFile(`${arquivo}.tmp`, JSON.stringify(todos));
      await rename(`${arquivo}.tmp`, arquivo);
    });
    fila = vez.catch(() => {});
    return vez;
  }

  return {
    de: async (tipo, id) => (await ler())[`${tipo}-${id}`] ?? {},
    guardar: (tipo, id, servico, achado) => mudar((todos) => { (todos[`${tipo}-${id}`] ??= {})[servico] = achado; }),
    esquecer: (tipo, id, servico) => mudar((todos) => { delete todos[`${tipo}-${id}`]?.[servico]; }),
  };
}
