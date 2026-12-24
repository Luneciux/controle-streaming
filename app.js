import { $, pedir, recado } from './celular/base.js';
import { prepararBusca, telaBuscar, telaInicio } from './celular/catalogo.js';
import { telaListas } from './celular/listas.js';
import { carregarPessoas, casa, telaPerfis } from './celular/perfis.js';
import { aberto, acompanhar, pegarRecado } from './celular/player.js';
import { abrirTitulo, sairDoTitulo } from './celular/titulo.js';

const TELAS = ['inicio', 'buscar', 'listas', 'perfil', 'titulo', 'player', 'sobre'];
const rolagens = {};
let telaAtual = null;
let telasVistas = 0;
let inicioDe = null; // o início só é refeito quando muda o perfil ou passa um tempo
let inicioEm = 0;

async function mostrarUso() {
  try {
    const { consultas, plano } = await pedir('uso');
    $('uso').textContent = `Links: ${consultas} de ${plano.toLocaleString('pt-BR')} consultas usadas neste mês.`;
  } catch {
    $('uso').textContent = '';
  }
}

/** Cada tela é um #, então o botão voltar do celular funciona. */
async function navegar() {
  const [, endereco = '', id = ''] = location.hash.split('/');
  const nome = endereco === 'lista' ? 'listas' : endereco;
  const ehTitulo = /^(movie|tv)$/.test(nome) && /^\d{1,8}$/.test(id);
  const tela = ehTitulo ? 'titulo' : TELAS.includes(nome) && nome !== 'titulo' ? nome : 'inicio';
  if (telaAtual) rolagens[telaAtual] = scrollY;
  telaAtual = tela;
  telasVistas += 1;
  sairDoTitulo();
  for (const t of TELAS) $(t).hidden = t !== tela;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.dataset.tela === tela) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('faixa').hidden = !aberto || tela === 'player';
  document.body.classList.toggle('no-player', tela === 'player');
  document.body.classList.toggle('com-faixa', !$('faixa').hidden);
  recado(pegarRecado());
  // Telas que guardam o que já mostravam voltam para o mesmo ponto.
  scrollTo(0, ['inicio', 'buscar', 'listas'].includes(tela) ? rolagens[tela] ?? 0 : 0);

  try {
    if (tela === 'titulo') await abrirTitulo($('titulo'), nome, id);
    if (tela === 'buscar') telaBuscar();
    if (tela === 'listas') await telaListas($('listas'), id);
    if (tela === 'perfil') {
      await telaPerfis($('perfis'));
      mostrarUso();
    }
    if (tela === 'inicio') {
      await carregarPessoas();
      const velho = Date.now() - inicioEm > 10 * 60 * 1000;
      const agora = [casa.eu?.id, casa.streamings].join();
      if (inicioDe !== agora || velho) {
        inicioDe = agora;
        inicioEm = Date.now();
        await telaInicio($('inicio'));
      }
    }
  } catch (erro) {
    if (tela === 'inicio') inicioDe = null; // tenta de novo na próxima vez
    recado(erro.message, true);
  }
}

$('minimizar').addEventListener('click', () => { if (telasVistas > 1) history.back(); else location.hash = '#/'; });
prepararBusca();
acompanhar();
history.scrollRestoration = 'manual';
addEventListener('hashchange', navegar);

// Na primeira vez neste aparelho, pergunta quem está assistindo.
carregarPessoas().catch(() => {}).then(() => {
  if ((!casa.eu || !casa.streamings) && !location.hash.slice(2)) location.replace('#/perfil');
  else navegar();
});
