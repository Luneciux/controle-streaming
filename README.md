# Controle Streaming

Escolha um filme ou série no celular e ele abre no Chrome do notebook ligado à TV ou ao projetor. O celular também vira o controle do vídeo.

Funciona com Netflix, Prime Video, HBO Max, Disney+ e Crunchyroll, no catálogo do Brasil. Você precisa assinar os serviços e estar com a sua conta aberta neles no Chrome do notebook.

## O que faz

- Mostra o catálogo com busca, filtros (idade, gênero, tema, duração e outros) e recomendações.
- Tem perfis e listas compartilhadas entre os celulares da casa.
- Abre o título no notebook e controla play, volume, avanço e tela cheia.
- Com o modo offline, o catálogo e as listas funcionam com o notebook desligado. Quando ele liga, tudo sincroniza.
- Com a extensão, mostra o tempo do vídeo, procura títulos dentro do streaming e clica nos botões de pular que o próprio site mostra.

## O que você precisa

- Notebook com Windows e Google Chrome
- [Node.js](https://nodejs.org/) 20 ou mais novo
- Celular na mesma rede Wi-Fi
- Duas chaves gratuitas, de uso pessoal

## Instalação

1. Baixe este repositório (botão **Code**, depois **Download ZIP**) e extraia em uma pasta sua.
2. Abra `iniciar.bat`. Na primeira vez, ele instala o que falta e cria o arquivo `.env`.
3. Consiga as chaves e cole cada uma no `.env`, depois do sinal de igual. Salve o arquivo.
   - `TMDB_TOKEN`: crie uma conta no [TMDB](https://www.themoviedb.org/settings/api) e copie o **Token de Leitura da API**, que é o mais longo.
   - `MOTN_KEY`: crie uma conta no [site de desenvolvedores da Movie of the Night](https://developers.movieofthenight.com/) e copie a chave.
4. Deixe a rede da sua casa marcada como privada: Configurações do Windows, Rede e Internet, Wi-Fi, propriedades da sua rede.
5. Se o celular não conseguir abrir o app, use `liberar-firewall.bat`. Ele explica a regra e pede confirmação. `remover-firewall.bat` desfaz.
6. Leia com o celular o QR code que abre no notebook. Se o Chrome não for o navegador padrão, defina-o como padrão.

### Extensão (opcional)

1. No Chrome do notebook, abra `chrome://extensions`.
2. Ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta `extensao`.

### Modo offline (opcional, Chrome no Android)

1. Com o app aberto pelo QR code, toque no ícone do notebook, no menu, e em **Habilitar modo offline**.
2. Abre a versão hospedada no GitHub Pages. Toque em **Conectar ao notebook** e permita o acesso à rede local.
3. Toque de novo no ícone do notebook e em **Instalar na tela inicial**. Passe a usar esse app.

O ponto verde no ícone do notebook mostra que ele está conectado e que dá para assistir. A página hospedada só tem o código. Listas, perfis e a chave do TMDB ficam no seu celular e no seu notebook. No iPhone, continue usando o app pelo QR code.

Se você fez uma cópia (fork), ative o Pages nela e troque o endereço `luneciux.github.io` em `servidor.js` e em `celular/conexao.js`. Sem trocar, o app usa a página deste repositório.

## Limites

- O plano gratuito dos links tem 1.000 consultas por mês, e o app para em 950. Só gasta consulta ao pedir para reproduzir um título que ainda não está salvo.
- Os sites dos streamings mudam. Um botão pode deixar de funcionar até o app ser ajustado.
- Anúncios obrigatórios não são pulados.
- O endereço do QR code dá acesso ao controle. Não o compartilhe, e nunca abra a porta 8765 para a internet.
- Perfis servem para separar listas. Eles não têm senha.

## Créditos

- Catálogo e imagens: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB.
- Disponibilidade no catálogo: [JustWatch](https://www.justwatch.com/), por meio do TMDB.
- Links: [Streaming Availability API](https://www.movieofthenight.com/about/api), da Movie of the Night.
- Fonte: [Onest](https://github.com/googlefonts/onest), com a licença SIL Open Font (em `fontes/`).

Projeto pessoal e não comercial, sem vínculo com os streamings citados.
