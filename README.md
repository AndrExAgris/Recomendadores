# Recomendadores

Recomendações de filmes, animes, mangás, jogos e livros a partir do que você já viu, leu e jogou. Tudo roda num container Docker na sua máquina ou no seu servidor de casa, e os seus dados ficam com você.

| Mídia | De onde vêm os seus dados | Situação |
| --- | --- | --- |
| Filmes | Exportação do Letterboxd (o `.zip`) | Pronto |
| Animes | Sua lista pública do AniList | Pronto |
| Mangás | Sua lista pública do AniList | Pronto |
| Jogos | Seu perfil público da Steam | Pronto |
| Livros | Sua estante do Skoob | Pronto |

## 1. Chaves de API

Só duas mídias precisam de chave. As chaves são gratuitas.

| Chave | Para quê | Onde conseguir |
| --- | --- | --- |
| `TMDB_API_KEY` | Filmes | Crie uma conta em [themoviedb.org](https://www.themoviedb.org/signup) e peça a chave em [Configurações → API](https://www.themoviedb.org/settings/api). Serve a "API Key" (32 caracteres) ou o "API Read Access Token" (o longo, que começa com `eyJ`). |
| `STEAM_API_KEY` | Jogos | Entre na Steam e registre a chave em [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey). Em "nome de domínio", qualquer nome serve (por exemplo `localhost`). |
| `OPEN_LIBRARY_CONTATO` | Livros (opcional) | Não é chave: é um email de contato que a Open Library recebe em cada pedido e, com ele, libera mais pedidos por segundo. Pode ficar vazio. |
| `SKOOB_EMAIL` | Livros (opcional) | Não é chave: o email da sua conta do Skoob, só para já vir preenchido na importação. A senha é digitada na página e nunca fica no arquivo. |

Animes e mangás (AniList) não precisam de chave. A senha do Skoob não vai no arquivo: ela é digitado na página e fica só na memória do container (veja "Seus dados"). Livros: o Skoob bloqueia pedidos que não vêm de um navegador, então a estante entra por um arquivo que você baixa com um comando no próprio Skoob (a página de livros mostra o passo a passo).

## 2. Arquivo `.env`

Copie o exemplo e preencha:

```sh
cp .env.example .env
```

O `.env` fica assim (valores de exemplo, use os seus):

```sh
TMDB_API_KEY=0123456789abcdef0123456789abcdef
STEAM_API_KEY=ABCDEF0123456789ABCDEF0123456789
OPEN_LIBRARY_CONTATO=voce@exemplo.com
SKOOB_EMAIL=voce@exemplo.com
```

Chave vazia só desliga a mídia que depende dela; o resto funciona. Depois de mudar o `.env`, reinicie (`make restart`).

## 3. Subir e derrubar

Precisa do Docker com o plugin Compose. Na pasta do projeto:

| O que fazer | Com make | Sem make |
| --- | --- | --- |
| Subir (e reconstruir depois de atualizar) | `make up` | `mkdir -p dados && docker compose up -d --build` |
| Derrubar | `make down` | `docker compose down` |
| Reiniciar | `make restart` | `docker compose down && docker compose up -d --build` |
| Ver os logs | `make logs` | `docker compose logs -f` |
| Ver se está rodando | `make status` | `docker compose ps` |
| Atualizar para a última versão | `make update` | `git pull && docker compose up -d --build` |
| Apagar a imagem (o banco fica) | `make clean` | `docker compose down --rmi local` |
| Rodar os testes | `make testes` | `docker run --rm -v "$PWD":/app:ro -w /app node:24-alpine node --test 'testes/*.test.js'` |

O `make up` cria o `.env` a partir do `.env.example` se ele não existir e roda o container com o seu usuário, para a pasta `dados/` ser sua. Sem o make, o container usa o usuário 1000; se o seu for outro, rode `USUARIO_ID=$(id -u) GRUPO_ID=$(id -g) docker compose up -d --build`.

Sem Docker: Node.js 24 ou mais novo e `npm start` (não há dependências para instalar). Nesse caso o servidor só atende a própria máquina, a não ser que você defina `HOST=0.0.0.0`.

## 4. Endereços

Tudo fica numa porta só, a **8150**. Na própria máquina, abra `http://localhost:8150`; de outro aparelho da rede, `http://<ip-da-máquina>:8150` (por exemplo `http://192.168.0.10:8150`).

| Endereço | O que é |
| --- | --- |
| `/` | Início, com as mídias disponíveis |
| `/filmes/` | Filmes: envie o `.zip` exportado do Letterboxd (Settings → Import & Export → Export your data) |
| `/animes/` | Animes: digite o seu usuário do AniList. Abas Por usuários, Por conteúdo e Novidades |
| `/mangas/` | Mangás: digite o seu usuário do AniList. Abas Recomendações e Novidades |
| `/jogos/` | Jogos: o link do seu perfil da Steam (perfil e "Detalhes de jogos" públicos). Abas Perfil, Recomendações e Continuações |
| `/livros/` | Livros: entre com o email e a senha do Skoob (ou cole o token). Perfil com Continuações e Conferência, e Recomendações |
| `/api/saude` | Responde `{"ok":true}` quando o servidor está de pé |

Para mudar a porta, troque o primeiro número em `ports` no `docker-compose.yml` (por exemplo `"9000:8150"`).

## Seus dados

- As chaves ficam só no `.env`, que está no `.gitignore`. A página só sabe se cada chave existe, nunca o valor, e nenhuma chave aparece nos logs.
- O login do Skoob não é gravado: a senha só passa pelo servidor a caminho do Skoob, e o token fica só na memória do container (para "Importar de novo" sem digitar a senha). Derrubou ou reiniciou o container, é preciso entrar de novo. A estante importada fica no banco.
- O banco SQLite fica em `dados/recomendadores.sqlite`: o cache dos catálogos e o que você importou. Ele sobrevive a `make down` e `make clean`; para começar do zero, apague a pasta `dados/`.
- O navegador fala só com o seu servidor. Quem chama o TMDB, o AniList, a Steam e as outras fontes é o servidor. A exceção são as capas, que vêm direto dos sites de imagem do TMDB e do AniList.

## Como recomenda

Cada mídia tem visões separadas, sem misturar métodos:

- **Por conteúdo** (filmes, animes, jogos e livros): o seu gosto por autoria, elenco, estúdios, staff, temas, tags e gêneros, medido pelas suas notas (nos jogos, pelas horas e conquistas), mais a nota pública calibrada pelas suas.
- **Por usuários** (animes e mangás): as recomendações que os usuários do AniList fizeram para as obras de que você gostou.
- **Popularidade**: um controle igual em todas as mídias. "Equilibrado" (padrão) tira metade da vantagem que a fama dá a uma obra; "Menos conhecidos" tira toda; "Mais conhecidos" não tira nada.
- **Continuações** ficam numa aba própria: as recomendações trazem franquias novas pela primeira obra. Filmes pelas coleções do TMDB, animes e mangás pelas relações do AniList, jogos e livros pelo Wikidata (série e "seguido por").

Os detalhes estão em [`docs/analise-motores.md`](docs/analise-motores.md) e [`docs/plano-unificacao.md`](docs/plano-unificacao.md).

## Quem fez

André idealiza, desenha, decide o conteúdo e testa. A programação é feita pelo Claude Code.

## Licença

GPL-3.0. A interface usa o [Open Design](https://github.com/AndrExAgris/OpenDesign) (cópia em `web/open-design/`, com as licenças das fontes e dos ícones) e ícones Tabler (MIT). Dados de filmes do TMDB (este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB), de animes e mangás do AniList, de jogos da Steam e do SteamSpy, de livros do Skoob, da Open Library e do Wikidata, notas externas e continuações pelo Wikidata e dublagem em português pela Dublapédia.
