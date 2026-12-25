import { $, botao, criar, ganchos, hospedado, pedir, recado } from './celular/base.js';
import { prepararBusca, telaBuscar, telaInicio } from './celular/catalogo.js';
import { abrirDispositivo, botaoOffline, conexao, vigiar } from './celular/conexao.js';
import { telaListas } from './celular/listas.js';
import { carregarPessoas, casa, escolherPerfil, telaPerfis } from './celular/perfis.js';
import { aberto, acompanhar, pegarRecado } from './celular/player.js';
import { abrirTitulo, sairDoTitulo } from './celular/titulo.js';

const local = hospedado ? await import('./celular/local.js') : null;
const conectado = !local || await local.pareado(); // depois de conectar, a página recarrega
if (local) conexao.nome = await local.nomeDoNotebook();
const TELAS = ['inicio', 'buscar', 'listas', 'perfil', 'titulo', 'player', 'sobre'];
const rolagens = {};
let telaAtual = null;
let telasVistas = 0;
let inicioDe = null; // o início só é refeito quando muda o perfil ou passa um tempo
let inicioEm = 0;

async function mostrarUso() {
  if (!conexao.ligado) return $('uso').replaceChildren();
  try {
    const { consultas, plano } = await pedir('uso');
    $('uso').textContent = `Links: ${consultas} de ${plano.toLocaleString('pt-BR')} consultas usadas neste mês.`;
  } catch {
    $('uso').textContent = '';
  }
}

/** Só na versão hospedada, antes de conhecer o notebook. O endereço vem do app aberto pelo QR code. */
function telaConectar(area, [host = '', chave = '', perfil = '']) {
  document.body.classList.add('no-player');
  const temEndereco = local.enderecoValido(host, chave);
  area.replaceChildren(criar('div', { classe: 'nada' },
    criar('h1', { texto: 'Modo offline' }),
    ...(temEndereco ? [
      criar('p', { texto: 'Suas listas vão ficar também neste celular, para usar com o notebook desligado. O Chrome vai pedir acesso à rede local: toque em Permitir.' }),
      botao('Conectar ao notebook', async (evento) => {
        const b = evento.currentTarget;
        b.disabled = true;
        recado('Conectando…', false, true);
        try {
          if (!await local.parear(host, chave)) return recado('');
          escolherPerfil({ id: perfil });
          location.replace('#/');
          location.reload();
        } catch (erro) {
          recado(erro.message, true, true);
        } finally {
          b.disabled = false;
        }
      }, { classe: 'principal' }),
      criar('a', { classe: 'voltar', href: `http://${host}:8765/c/${chave}/`, texto: 'Voltar ao app do notebook' }),
    ] : [
      criar('p', { texto: 'Com o notebook ligado, leia o QR code dele e toque em Habilitar modo offline.' }),
    ])));
}

/** Cada tela é um #, então o botão voltar do celular funciona. */
async function navegar() {
  const [, endereco = '', id = '', ...resto] = location.hash.split('/');
  if (local && (endereco === 'conectar' || !conectado)) {
    for (const t of TELAS) $(t).hidden = true;
    $('conectar').hidden = false;
    return telaConectar($('conectar'), endereco === 'conectar' ? [id, ...resto] : []);
  }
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
$('conexao').addEventListener('click', abrirDispositivo);
$('player-desligado').addEventListener('click', abrirDispositivo);
$('ir-teste').hidden = hospedado;
$('offline').append(botaoOffline() ?? '');
prepararBusca();
history.scrollRestoration = 'manual';
addEventListener('hashchange', navegar);

/** Chegou novidade do notebook: outra pessoa pode ter mexido nas listas. */
ganchos.aoSincronizar = async (recusadas) => {
  if (recusadas.length) recado(`O notebook não aceitou ${recusadas.length === 1 ? 'uma mudança' : `${recusadas.length} mudanças`}: ${recusadas[0].erro}`, true);
  await carregarPessoas().catch(() => {});
  if (telaAtual === 'listas' && !document.querySelector('dialog[open]')) telaListas($('listas')).catch(() => {});
};

if (!conectado) navegar();
else {
  acompanhar();
  vigiar();
  // Na primeira vez neste aparelho, pergunta quem está assistindo.
  carregarPessoas().catch(() => {}).then(() => {
    if ((!casa.eu || !casa.streamings) && !location.hash.slice(2)) location.replace('#/perfil');
    else navegar();
  });
}
if (local) navigator.serviceWorker?.register('sw.js').catch((erro) => console.error('Sem uso offline:', erro.message));
