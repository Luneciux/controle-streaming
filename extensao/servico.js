// Única parte da extensão que fala com o programa do notebook.
const SERVIDOR = 'http://localhost:8765/extensao/';

async function postar(rota, corpo, chave) {
  const resposta = await fetch(SERVIDOR + rota, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(chave && { 'X-Chave-Extensao': chave }) },
    body: JSON.stringify(corpo),
  });
  return { status: resposta.status, dados: await resposta.json() };
}

/** A chave muda a cada início do programa e fica só na memória do Chrome. */
async function parear() {
  const { status, dados } = await postar('parear', { versao: chrome.runtime.getManifest().version });
  if (status !== 200) throw new Error('sem pareamento');
  await chrome.storage.session.set({ chave: dados.chave });
  return dados.chave;
}

async function enviar(rota, corpo) {
  const { chave } = await chrome.storage.session.get('chave');
  let resposta = await postar(rota, corpo, chave ?? await parear());
  if (resposta.status === 403) resposta = await postar(rota, corpo, await parear());
  return resposta.status === 200 ? resposta.dados : null;
}

// Avisa o programa logo ao instalar ou recarregar, para dar para conferir a instalação.
chrome.runtime.onInstalled.addListener(() => { parear().catch(() => {}); });

chrome.runtime.onMessage.addListener(({ tipo, ...corpo }, remetente, responder) => {
  if (remetente.id !== chrome.runtime.id || !remetente.tab?.active || !['estado', 'play', 'busca'].includes(tipo)) return false;
  if (tipo === 'busca') corpo.aba = remetente.tab.id;
  enviar(tipo, corpo).then(responder, () => responder(null));
  return true;
});
