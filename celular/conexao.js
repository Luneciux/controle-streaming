import { $, abrirJanela, botao, criar, ganchos, hospedado, icone, pedir, plural, recado } from './base.js';

/* ---------- O notebook está por perto? ---------- */

const RITMO = 8000;
const APP_HOSPEDADO = 'https://luneciux.github.io/controle-streaming/';
const IPHONE = /iPhone|iPad/.test(navigator.userAgent);

/** conferido = false até a primeira resposta. */
export const conexao = { conferido: false, ligado: false, nome: null, motivo: '' };
const ouvintes = new Set();
export const aoMudarConexao = (fazer) => ouvintes.add(fazer);

let emCurso = null;
/** toque = a pessoa tocou no botão: é quando o Chrome pode pedir a permissão. */
export function conferir({ toque = false } = {}) {
  emCurso ??= perguntar(toque).finally(() => { emCurso = null; });
  return emCurso;
}

async function perguntar(toque) {
  const antes = { ...conexao };
  const chamar = () => pedir('quem', { toque, espera: 4000 });
  try {
    // Uma falha só, com o Wi-Fi oscilando, não vale como desligado.
    const { nome } = await chamar().catch((erro) => {
      if (!antes.ligado) throw erro;
      return new Promise((ok) => setTimeout(ok, 1500)).then(chamar);
    });
    Object.assign(conexao, { ligado: true, nome, motivo: '' });
  } catch (erro) {
    Object.assign(conexao, { ligado: false, motivo: erro.message });
  }
  conexao.conferido = true;
  if (antes.conferido && antes.ligado === conexao.ligado && antes.nome === conexao.nome && antes.motivo === conexao.motivo) return;
  desenhar();
  if (antes.conferido && antes.ligado === conexao.ligado) return;
  if (conexao.ligado) recado(`Conectado a ${conexao.nome}.`);
  else if (antes.ligado) recado('O notebook desconectou. Suas listas continuam aqui.');
  for (const fazer of ouvintes) fazer();
}

export function vigiar() {
  desenhar();
  let relogio;
  const rodar = async () => {
    clearTimeout(relogio);
    if (document.hidden) return;
    await conferir();
    clearTimeout(relogio);
    relogio = setTimeout(rodar, RITMO);
  };
  for (const evento of ['visibilitychange', 'online', 'offline']) (evento === 'visibilitychange' ? document : window).addEventListener(evento, rodar);
  rodar();
}

function desenhar() {
  document.body.classList.toggle('desligado', !conexao.ligado);
  const texto = conexao.ligado ? `Conectado a ${conexao.nome}` : conexao.conferido ? 'Notebook desconectado' : 'Procurando o notebook';
  $('conexao').setAttribute('aria-label', texto);
  $('conexao').dataset.estado = conexao.ligado ? 'ligado' : conexao.conferido ? 'desligado' : 'procurando';
  for (const area of ['controle', 'extras']) $(area).inert = !conexao.ligado;
}

/* ---------- Janela do dispositivo ---------- */

let instalar = null;
addEventListener('beforeinstallprompt', (evento) => {
  evento.preventDefault();
  instalar = evento;
});

/** Leva à versão que abre sem o notebook, já com o endereço dele. A parte depois do # não vai para a internet. */
function habilitarOffline() {
  const [, , chave] = location.pathname.split('/');
  let perfil = '';
  try { perfil = localStorage.getItem('controle-perfil') ?? ''; } catch { /* escolhe de novo lá */ }
  location.href = `${APP_HOSPEDADO}#/conectar/${location.hostname}/${chave}/${perfil}`;
}

export function botaoOffline() {
  if (hospedado || IPHONE) return null;
  return botao('Habilitar modo offline', habilitarOffline, { simbolo: 'baixar', classe: 'cheio' });
}

export async function abrirDispositivo() {
  const partes = criar('div', { classe: 'dispositivo' });
  let ocupado = false;
  async function preencher() {
    const { ligado, nome, motivo } = conexao;
    const esperando = hospedado ? await ganchos.pendentes() : 0;
    const filhos = [
      criar('div', { classe: `aparelho ${ligado ? 'ligado' : ''}` }, icone('notebook'),
        criar('span', {}, criar('b', { texto: nome ?? 'Notebook' }), criar('small', { texto: ligado ? 'Conectado. Pronto para assistir.' : 'Desconectado' }))),
    ];
    if (!ligado) {
      filhos.push(criar('p', { texto: motivo.includes('bloqueando')
        ? 'Para liberar, toque no ícone ao lado do endereço do site, em Permissões, e permita a rede local. Depois volte aqui.'
        : `${motivo} ${hospedado ? 'Enquanto isso, você pode procurar títulos e montar listas.' : ''}` }));
      const tentar = botao(ocupado ? 'Procurando…' : 'Conectar', async () => {
        ocupado = true;
        preencher();
        await conferir({ toque: true });
        ocupado = false;
        preencher();
      }, { classe: 'principal cheio' });
      tentar.disabled = ocupado;
      filhos.push(tentar);
    }
    if (esperando) filhos.push(criar('p', { texto: `${plural(esperando, 'mudança', 'mudanças')} para enviar ao notebook.` }));
    if (instalar) {
      filhos.push(botao('Instalar na tela inicial', async () => {
        instalar.prompt();
        await instalar.userChoice;
        instalar = null;
        preencher();
      }, { simbolo: 'baixar', classe: 'cheio' }));
    }
    const offline = botaoOffline();
    if (offline) filhos.push(offline, criar('p', { texto: 'Para usar as listas com o notebook desligado. Funciona no Chrome do Android.' }));
    partes.replaceChildren(...filhos);
  }
  await preencher();
  abrirJanela('Assistir em', partes);
}
