/** Gaveta do celular (IndexedDB): pares de nome e valor. */
let banco;
function abrir() {
  banco ??= new Promise((ok, falha) => {
    const pedido = indexedDB.open('controle-streaming', 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore('dados');
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(new Error('O celular não deixou guardar os dados do app. Saia da navegação anônima e confira o espaço livre.'));
  });
  return banco;
}

/**
 * Lê e grava de uma vez, para duas abas não perderem nada uma da outra.
 * fazer recebe os valores pedidos e muda o objeto; não pode esperar nada. Se der erro, nada é gravado.
 */
export async function mexer(nomes, fazer) {
  const vez = (await abrir()).transaction('dados', 'readwrite');
  const gaveta = vez.objectStore('dados');
  return new Promise((ok, falha) => {
    const valores = {};
    let saida;
    let erro;
    let faltam = nomes.length;
    for (const nome of nomes) {
      gaveta.get(nome).onsuccess = ({ target }) => {
        valores[nome] = target.result;
        faltam -= 1;
        if (faltam) return;
        try {
          saida = fazer(valores);
          for (const [n, valor] of Object.entries(valores)) if (valor !== undefined) gaveta.put(valor, n);
        } catch (e) {
          erro = e;
          vez.abort();
        }
      };
    }
    vez.oncomplete = () => ok(saida);
    vez.onabort = () => falha(erro ?? new Error('Não consegui guardar no celular. Confira o espaço livre.'));
  });
}

export async function ler(...nomes) {
  const gaveta = (await abrir()).transaction('dados').objectStore('dados');
  return Object.fromEntries(await Promise.all(nomes.map((nome) => new Promise((ok, falha) => {
    const pedido = gaveta.get(nome);
    pedido.onsuccess = () => ok([nome, pedido.result]);
    pedido.onerror = () => falha(pedido.error);
  }))));
}
