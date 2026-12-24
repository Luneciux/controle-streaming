// Só age na aba que o app abriu com "Procurar" e uma vez por pedido. Compara os
// nomes na busca do próprio streaming e abre a página do título. Nunca clica em
// resultado, compra, aluguel, assinatura, plano nem perfil.
(() => {
  const servico = streamingDaPagina(location.hostname);
  if (!servico || window !== top) return;

  const PASSO = 500;
  const PRAZO = 25_000;
  const PRAZO_DO_BOTAO = 15_000;
  const ESPERA_DA_PESSOA = 120_000;
  const CERTEZA = 6;
  const FIRME = 3; // passos seguidos com a mesma resposta, porque os resultados chegam aos poucos
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const falar = (evento, extra) => chrome.runtime.sendMessage({
    tipo: 'busca', servico, evento, idade: Math.floor(performance.now()), ...extra,
  }).catch(() => null);
  const nomesDe = (el) => [el.getAttribute('aria-label'), el.textContent];

  let mexeram = false;
  for (const evento of ['pointerdown', 'keydown']) {
    addEventListener(evento, (e) => { if (e.isTrusted) mexeram = true; }, { capture: true, passive: true });
  }

  /**
   * Por que só a pessoa pode seguir daqui: { motivo, sinal }, ou null.
   * Página com busca é página normal, mesmo que tenha "Entrar" ou "Perfil" no menu.
   */
  function motivoDaEspera() {
    for (const el of procurarTudo(document, 'input[type="password"]')) if (estaVisivel(el)) return { motivo: 'entrada', sinal: 'senha' };
    if (acharCampo() || acharBotaoDeBusca()) return null;
    // Sem conta, a HBO mostra a apresentação, com botão de entrar. Com conta, o app usa este mesmo endereço.
    if (servico === 'hbo') {
      for (const el of procurarTudo(document, 'a[href^="https://auth.hbomax.com/login"]')) if (estaVisivel(el)) return { motivo: 'entrada', sinal: 'apresentacao' };
    }
    if (/\/(login|log-in|signin|sign-in)(\/|$)/i.test(location.pathname)) return { motivo: 'entrada', sinal: 'endereco' };
    if (/\/(profiles?|select-profile|profile-selection)(\/|$)/i.test(location.pathname)) return { motivo: 'perfil', sinal: 'endereco' };
    for (const el of procurarTudo(document, 'h1, h2, h3, h4, p, span, legend, [role="heading"]')) {
      if (pedePerfil(el.textContent) && estaVisivel(el)) return { motivo: 'perfil', sinal: 'pergunta' };
    }
    return null;
  }

  /** Avisa no celular e espera a pessoa entrar ou escolher o perfil, sem clicar em nada. Devolve se liberou. */
  async function esperarPessoa() {
    let espera;
    for (let vezes = 0; vezes < CERTEZA; vezes += 1) { // carregando, o site pode passar por essas telas sozinho
      espera = motivoDaEspera();
      if (!espera) return true;
      await esperar(PASSO);
    }
    await falar('login', { ...espera, onde: endereco() });
    const fim = Date.now() + ESPERA_DA_PESSOA;
    for (let livres = 0; livres < 3;) {
      if (Date.now() > fim) return false;
      await esperar(PASSO);
      livres = motivoDaEspera() ? 0 : livres + 1;
    }
    mexeram = false; // o clique foi para escolher o perfil
    await falar('voltou', { onde: endereco() });
    return true;
  }

  /* ---------- Diagnóstico: só etapa, endereço sem códigos e estrutura da busca ---------- */

  const semCodigos = (caminho) => caminho.replace(/[0-9a-f-]{20,}|[A-Z0-9]{10,}|\d{4,}/g, ':id');
  const endereco = () => location.hostname + semCodigos(location.pathname);
  const EH_BUSCA = /search|busca|pesquis|procur/i;

  function descrever(el) {
    const partes = [el.localName];
    for (const nome of ['type', 'role', 'name', 'data-testid', 'data-uia', 'aria-label', 'placeholder']) {
      const valor = el.getAttribute(nome);
      if (valor) partes.push(`${nome}=${valor.slice(0, 80)}`);
    }
    if (el.localName === 'a' && el.href) partes.push(`href=${semCodigos(new URL(el.href).pathname).slice(0, 100)}`);
    return partes.join(' ');
  }

  /** Só elementos de busca e, depois de digitar, os cartões de resultado. Nada de menu de conta ou perfil. */
  function estrutura(comResultados) {
    const linhas = [];
    for (const el of procurarTudo(document, 'input, a[href], button, [role="button"], [role="searchbox"]')) {
      const texto = descrever(el);
      if (/profile|perfil|account|conta/i.test(texto)) continue;
      const cartao = comResultados && el.localName === 'a' && /:id/.test(texto);
      if (EH_BUSCA.test(texto) || cartao) linhas.push(`${texto}${estaVisivel(el, false) ? '' : ' (invisível)'}`);
      if (linhas.length >= 20) break;
    }
    return linhas.join('\n').slice(0, 4000);
  }

  function acharCampo() {
    for (const el of procurarTudo(document, 'input')) {
      const pista = [el.type, el.name, el.placeholder, el.getAttribute('role'), el.getAttribute('aria-label')].join(' ');
      if (['text', 'search'].includes(el.type) && /busca|pesquis|procur|search/i.test(pista) && !el.disabled && estaVisivel(el)) return el;
    }
    return null;
  }

  /** O botão ou link da busca, pelo nome exato ou por levar a /search. */
  function acharBotaoDeBusca() {
    for (const el of procurarTudo(document, 'a[href], button, [role="button"]')) {
      const leva = el.localName === 'a' && el.origin === location.origin && /\/search\/?$/.test(el.pathname);
      if ((leva || nomesDe(el).some(ehDeBuscar)) && estaVisivel(el)) return el;
    }
    return null;
  }

  function escrever(campo, texto) {
    campo.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, texto);
    campo.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: texto, inputType: 'insertText' }));
  }

  function lerResultados() {
    const lista = [];
    for (const el of procurarTudo(document, 'a[href]')) {
      const pagina = lerPaginaDeTitulo(servico, el.href);
      if (!pagina || !estaVisivel(el, false)) continue;
      const rotulos = [...nomesDe(el), ...[...el.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')),
        ...[...el.querySelectorAll('img[alt]')].map((e) => e.alt),
        ...[...el.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => e.textContent)];
      lista.push({ ...pagina, href: el.href, rotulos: rotulos.filter((r) => r?.trim()) });
    }
    return lista;
  }

  async function procurarTitulo(pedido) {
    let fim = Date.now() + PRAZO;
    let escreveu = !pedido.digitar;
    let abriuCampo = false;
    let ultima = '';
    let iguais = 0;
    while (Date.now() < fim) {
      await esperar(PASSO);
      if (motivoDaEspera()) {
        if (!await esperarPessoa()) return;
        fim = Date.now() + PRAZO;
        abriuCampo = false;
      }
      if (mexeram) return falar('parou', { onde: endereco() });
      if (!escreveu) {
        const campo = acharCampo();
        if (campo) {
          escrever(campo, pedido.nomes[0]);
          escreveu = true;
          await falar('digitou', { onde: endereco() });
          await esperar(1500);
        } else if (!abriuCampo && document.readyState === 'complete') {
          const botao = acharBotaoDeBusca();
          botao?.click();
          abriuCampo = Boolean(botao);
        }
        continue;
      }
      const { resultado, motivo } = escolherResultado(lerResultados(), pedido);
      const resposta = resultado?.id ?? motivo;
      iguais = resposta === ultima ? iguais + 1 : 1;
      ultima = resposta;
      if (motivo === 'nenhum' || iguais < FIRME) continue; // pode ainda estar carregando
      if (motivo) return falar(motivo, { onde: endereco(), detalhe: estrutura(true) });
      const volta = await falar('achou', { href: resultado.href, onde: endereco() });
      if (volta?.abrir && !mexeram) location.assign(volta.abrir);
      return;
    }
    const fimDaBusca = !escreveu ? 'sem-campo' : ultima === 'varios' ? 'varios' : 'nenhum';
    return falar(fimDaBusca, { onde: endereco(), detalhe: estrutura(escreveu) });
  }

  /** Botões de assistir da área principal: nada de menu, janela de aviso ou cartão de outro título. */
  function acharBotoesDeAssistir({ alvo, nomes }) {
    const botoes = [];
    for (const el of procurarTudo(document, 'button, [role="button"], a[href]')) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || !estaVisivel(el)) continue;
      if (el.closest('header, nav, footer, form, dialog, [role="dialog"], [role="alertdialog"]')) continue;
      const cartao = el.closest('a[href]');
      const pagina = cartao && lerPaginaDeTitulo(servico, cartao.href);
      if (pagina && pagina.id !== alvo) continue;
      const textos = [el.getAttribute('aria-label'), el.innerText].filter((t) => t?.trim());
      const lidos = textos.map((t) => ehDeAssistir(t, nomes));
      // O nome acessível e o texto visível precisam concordar: nenhum pode falar de outra coisa.
      if (!textos.length || lidos.includes(null)) continue;
      if (botoes.some((b) => b.el.contains(el))) continue;
      botoes.push({ el, tipo: lidos.includes('retomar') ? 'retomar' : 'assistir', texto: textos[0], topo: el.getBoundingClientRect().top });
    }
    return botoes;
  }

  /** Para o diagnóstico: só botões que falam de assistir, com o texto. */
  function descreverBotoes() {
    const linhas = [];
    for (const el of procurarTudo(document, 'button, [role="button"], a[href]')) {
      const texto = (el.innerText ?? '').replace(/\s+/g, ' ').slice(0, 80);
      if (!/assist|reprod|retom|contin|inici|play|watch|resum|start|come[cç]/i.test(`${texto} ${el.getAttribute('aria-label')}`)) continue;
      if (/profile|perfil|account|conta/i.test(`${texto} ${descrever(el)}`)) continue;
      linhas.push(`${descrever(el)} texto=${texto}${estaVisivel(el) ? '' : ' (fora da tela)'}`);
      if (linhas.length >= 15) break;
    }
    return linhas.join('\n').slice(0, 4000);
  }

  /** Página do filme: aperta o botão de assistir, uma vez. */
  async function assistir(pedido) {
    let fim = Date.now() + PRAZO_DO_BOTAO;
    let anterior = null;
    while (Date.now() < fim) {
      await esperar(PASSO);
      if (motivoDaEspera()) {
        if (!await esperarPessoa()) return;
        fim = Date.now() + PRAZO_DO_BOTAO;
      }
      if (mexeram) return falar('parou', { onde: endereco(), detalhe: descreverBotoes() });
      if (lerPaginaDeTitulo(servico, location.href)?.id !== pedido.alvo) continue;
      const botao = escolherBotao(acharBotoesDeAssistir(pedido));
      // Espera o texto firmar: a página pode trocar "Iniciar" por "Retome" ao carregar.
      if (!botao || botao.texto !== anterior) {
        anterior = botao?.texto ?? null;
        continue;
      }
      await falar('tocou', { onde: endereco(), detalhe: descrever(botao.el) + ` texto=${botao.texto.slice(0, 80)}` });
      return botao.el.click();
    }
    return falar('sem-play', { onde: endereco(), detalhe: descreverBotoes() });
  }

  (async () => {
    for (const espera of [0, 1500, 3000]) {
      await esperar(espera);
      const pedido = await falar('chegou', { onde: endereco() });
      if (pedido?.etapa === 'procurar') return procurarTitulo(pedido);
      if (pedido?.etapa === 'play') return assistir(pedido);
    }
  })();
})();
