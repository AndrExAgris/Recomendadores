# Recomendadores

Recomendações de filmes, mangás e animes, jogos e livros num projeto só, a partir do que você já viu, leu e jogou. Cada mídia entra por um adaptador (Letterboxd e TMDB, AniList, Steam, Skoob com Open Library e Wikidata) e todas passam pelo mesmo motor de recomendação.

Roda num container Docker no servidor de casa. O plano completo está em [`docs/plano-unificacao.md`](docs/plano-unificacao.md) e o levantamento dos recomendadores antigos em [`docs/inventario.md`](docs/inventario.md).

## Quem fez

André idealiza, desenha, decide o conteúdo e testa o app. A programação é feita pelo Claude Code.

## Situação

Fases 1 a 4 do plano feitas: **filmes** e **mangás e animes** já funcionam aqui, com as mesmas recomendações dos antigos (conferido com os mesmos dados, ver `ferramentas/comparar-*.mjs`). Jogos chegam na fase 5 e livros na 6; até lá, os recomendadores antigos continuam funcionando no repositório Projetos.

- **Filmes** (`/filmes/`): envie o `.zip` da exportação do Letterboxd. Dados do TMDB (chave no `.env`), notas do IMDb, Rotten Tomatoes e Metacritic pelo Wikidata.
- **Mangás e animes** (`/animes/`): digite o usuário do AniList (lista pública, sem chave). Recomendações dos usuários do AniList agrupadas por franquia, aba Novidades com as continuações do que você completou, filtro de dublagem pelo AniList e, em português, pelo banco da Dublapédia (montado pelo servidor em Dublagem e dados; fica no banco e vale para todos).

## Rodar

No servidor, nesta pasta:

```sh
make up        # sobe na porta 8150 (cria o .env a partir do .env.example se faltar)
make down | restart | clean | update | logs | status
make testes    # testes num container com Node 24
```

Depois abra `http://<ip-do-servidor>:8150`.

Sem Docker: Node 24 ou mais novo (por causa do `node:sqlite`) e `npm start`. Não há dependências para instalar.

## Chaves e logins

- **Chaves de API** (TMDB, Steam) ficam só no `.env` do servidor, lido pelo container. O `.env` está no `.gitignore`; no repositório só existe o `.env.example`, com os nomes das variáveis. A página só fica sabendo se cada chave está configurada, nunca o valor.
- **Login do Skoob** é digitado na página na hora de importar e fica só na memória do container enquanto ele estiver de pé. Não vai para o banco nem para o disco: depois de um `make restart`, é preciso entrar de novo.
- O navegador fala só com o servidor do projeto; ele é quem chama o TMDB, o AniList, a Dublapédia, a Steam, o Skoob e as outras fontes. A exceção são as capas, que a página carrega direto dos sites de imagem do TMDB e do AniList.

## Como é feito

- **Backend:** Node.js 24, sem dependências de npm (`node:http`, `node:sqlite`, `node:test`).
- **Banco:** SQLite em `dados/recomendadores.sqlite` (volume do container): obras canônicas, ids externos, criadores, registros importados e cache dos catálogos.
- **Modelo comum** (`src/modelo.js`): Obra, Registro e Perfil.
- **Adaptadores** (`src/adaptadores/`): o contrato fica em `contrato.js` (importar, resolver, metadados, candidatos, gosto e pesos padrão; continuações e por usuários são opcionais).
- **Motor** (`src/motor/index.js`): as sete etapas do plano, ainda vazias.
- **Página** (`web/`): Open Design ([AndrExAgris/OpenDesign](https://github.com/AndrExAgris/OpenDesign)), cópia em `web/open-design/` feita pelo instalador de lá, sem edição.

## Licença

GPL-3.0. Créditos do Open Design, das fontes e dos ícones em `web/open-design/` (`LICENSE` e `fontes/licencas/`); ícones Tabler (MIT).
