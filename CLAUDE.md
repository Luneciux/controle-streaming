# Controle Streaming

App local: um servidor Node no notebook Windows serve uma página para o celular, na mesma rede. O celular escolhe o título e o notebook abre no Chrome. No modo offline, a mesma página roda hospedada no GitHub Pages, e o celular funciona sem o notebook. Há um controle remoto (teclas enviadas por um auxiliar em PowerShell) e uma extensão opcional do Chrome. Textos e código em português.

## Regras

- Nunca peça as chaves na conversa, nem as mostre ou registre. A pessoa cola no `.env`. Para conferir, diga só se cada uma está preenchida.
- Não mostre o conteúdo de `chave.txt` nem o endereço do QR code.
- Peça confirmação antes de mexer no firewall ou na rede.
- Nunca abra a porta 8765 para a internet (roteador, túnel ou similar).
- Não pule, acelere, bloqueie nem esconda anúncios obrigatórios. A extensão só clica em botões de pular visíveis e habilitados. Ela nunca compra, aluga, assina nem troca de perfil.
- O celular só envia ações de uma lista fixa. Nunca aceite tecla ou texto livre vindo dele.
- A página hospedada é pública: nela só entra código. Chaves, listas e endereços ficam no celular e no notebook. A `MOTN_KEY` nunca sai do notebook.
- Não gaste consultas da Movie of the Night (MOTN) em testes: use respostas falsas. O plano tem 1.000 por mês.
- Não leia senhas, cookies ou dados do navegador.

## Instalar

Confira cada passo antes de ir para o próximo.

1. `node --version`: precisa ser 20 ou mais. Se faltar, a pessoa instala pelo https://nodejs.org/.
2. `npm ci`. Confira com `npm test`: tudo deve passar, sem chaves e sem internet.
3. Copie `.env.example` para `.env`, se ainda não existir.
4. **A pessoa** cria as chaves e cola no `.env`: `TMDB_TOKEN` (Token de Leitura da API, o mais longo, em https://www.themoviedb.org/settings/api) e `MOTN_KEY` (https://developers.movieofthenight.com/). O arquivo é lido a cada uso, então não precisa reiniciar.
5. Inicie com `npm start`, em segundo plano. Com `npm start -- --sem-abrir`, a página do QR code não abre. Confira se `http://localhost:8765/` responde 200.
6. **A pessoa** lê o QR code com o celular na mesma rede, escolhe os streamings e cria o perfil.
7. Se o celular não abrir a página, veja "Problemas comuns".
8. Opcional: **a pessoa** instala a extensão em `chrome://extensions` (Modo do desenvolvedor, Carregar sem compactação, pasta `extensao`). O Chrome não permite fazer isso por comando.

## Problemas comuns

| Sintoma | Causa e solução |
| --- | --- |
| O celular não abre a página | Rede do Windows marcada como pública: a pessoa muda para privada. Depois, `liberar-firewall.bat`, que pede confirmação e o aviso do Windows. Confira também se o celular está no mesmo Wi-Fi, e não em rede de convidados. |
| "A porta 8765 já está em uso" | O app já está aberto em outra janela. |
| "O TMDB recusou a chave" | Foi colada a chave curta. Use o Token de Leitura. |
| O link abre em outro navegador | O app usa o navegador padrão. A pessoa define o Chrome. |
| O vídeo abre pausado | HBO Max e Disney+ não tocam sozinhos. A extensão dá o play, ou use o botão do celular. |
| As teclas não fazem nada | A janela do streaming precisa estar em primeiro plano no notebook. |
| Extensão desligada depois de reiniciar o app | Normal. Ela volta ao abrir ou recarregar um streaming. |
| O celular não conecta no modo offline | O endereço do notebook pode ter mudado: a pessoa lê o QR code e toca de novo em Habilitar modo offline. Se o Chrome bloqueou a rede local, ela libera nas permissões do site. |
| O modo offline não mudou depois de um envio | Faltou `npm run versao`, ou o app precisa ser fechado e aberto de novo. |
| Mudou algo em `extensao/` | A pessoa clica em recarregar em `chrome://extensions` e atualiza a aba do streaming. |

## Código

- `servidor.js`: rotas, segurança e início. As rotas do celular ficam em `/c/CHAVE/`. As da extensão, em `/extensao/`, só aceitam o próprio notebook.
- `catalogo.js`: TMDB, filtros, recomendações e fotos de perfil.
- `casa.js` (regras de perfis e listas), `consultas.js`, `catalogo.js` e `comum.js` rodam no notebook e no celular: não podem usar nada do Node. `chaves.js` lê o `.env`.
- `disponibilidade.js`: links da MOTN, com cache em `dados/` e limite mensal.
- `pessoas.js`: guarda streamings da casa, perfis, listas e histórico em `dados/pessoas.json`, e recebe o que o celular mudou longe (`sincronizar`).
- `achados.js`: páginas que a extensão encontrou na busca do streaming.
- `controle.js`: teclas no Windows. `ponte.js`: conversa com a extensão.
- `index.html`, `estilo.css`, `app.js` e `celular/`: a página do celular, sem framework, igual nos dois modos. `celular/conexao.js` diz se o notebook está por perto. Texto entra só por `textContent`.
- Só no modo offline: `celular/local.js` responde no lugar do notebook, `celular/guarda.js` grava no celular e `sw.js` guarda a página. O GitHub Pages publica a raiz da `main` a cada envio. Mudou algo que o `sw.js` lista? Rode `npm run versao` antes de enviar; o teste confere.
- `fontes/`: a fonte Onest (licença OFL, no mesmo diretório), servida pelo próprio app.
- `extensao/`: Manifest V3. O campo `key` do manifesto é público e mantém o id fixo que o servidor confere.

A política de segurança da página não permite script nem estilo dentro do HTML.

## Testar

`npm test` roda tudo, sem internet. Ao criar um servidor em teste, passe `pessoas`, `achados` e `disponibilidade` com pasta temporária, para não gravar em `dados/`.
