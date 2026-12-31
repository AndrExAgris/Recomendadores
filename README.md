# Recomendadores

Recomendações de filmes, animes, mangás e jogos a partir do que você já viu, leu e jogou. Tudo roda num container Docker na sua máquina ou no seu servidor de casa, e os seus dados ficam com você.

| Mídia | De onde vêm os seus dados | Situação |
| --- | --- | --- |
| Filmes | Exportação do Letterboxd (o `.zip`) | Pronto |
| Animes | Sua lista pública do AniList | Pronto |
| Mangás | Sua lista pública do AniList | Pronto |
| Jogos | Seu perfil público da Steam | Pronto |

## 1. Chaves de API

Só filmes e jogos precisam de chave. As chaves são gratuitas.

| Chave | Para quê | Onde conseguir |
| --- | --- | --- |
| `TMDB_API_KEY` | Filmes | Crie uma conta em [themoviedb.org](https://www.themoviedb.org/signup) e peça a chave em [Configurações → API](https://www.themoviedb.org/settings/api). Serve a "API Key" (32 caracteres) ou o "API Read Access Token" (o longo, que começa com `eyJ`). |
| `STEAM_API_KEY` | Jogos | Entre na Steam e registre a chave em [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey). Em "nome de domínio", qualquer nome serve (por exemplo `localhost`). |
| `OMDB_API_KEY` | Filmes, opcional: mostra a nota do Rotten Tomatoes | Peça a chave gratuita em [omdbapi.com](https://www.omdbapi.com/apikey.aspx). Sem ela, a página só não mostra essa nota. |

Animes e mangás (AniList) não precisam de chave.

## 2. Arquivo `.env`

Copie o exemplo e preencha:

```sh
cp .env.example .env
```

O `.env` fica assim (valores de exemplo, use os seus):

```sh
TMDB_API_KEY=0123456789abcdef0123456789abcdef
STEAM_API_KEY=ABCDEF0123456789ABCDEF0123456789
OMDB_API_KEY=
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
| Ver se está rodando e respondendo | `make status` | `docker compose ps` |
| Atualizar para a última versão | `make update` | `git pull && docker compose up -d --build` |
| Apagar a imagem (o banco fica) | `make clean` | `docker compose down --rmi local` |
| Rodar os testes | `make testes` | `docker run --rm -v "$PWD":/app:ro -w /app node:24-alpine node --test 'testes/*.test.js'` |
| Gerar as relações do MovieLens (filmes) | `make movielens` | `docker compose run --rm recomendadores node src/adaptadores/filmes/movielens.js` |
| Medir o recomendador de filmes | `make avaliar-filmes USUARIO=nome` | |
| Gerar as relações entre jogos | `make bibliotecas` | `docker compose run --rm recomendadores node src/adaptadores/jogos/bibliotecas.js` |
| Medir o recomendador de jogos | `make avaliar-jogos PERFIL=nome` | |

O `make up` espera o servidor responder antes de dizer que está no ar; se ele não subir, mostra o motivo. Ele cria o `.env` a partir do `.env.example` se ele não existir e roda o container com o seu usuário, para a pasta `dados/` ser sua. Sem o make, o container usa o usuário 1000; se o seu for outro, rode `USUARIO_ID=$(id -u) GRUPO_ID=$(id -g) docker compose up -d --build`.

Sem Docker: Node.js 24 ou mais novo e `npm start` (não há dependências para instalar). Nesse caso o servidor só atende a própria máquina, a não ser que você defina `HOST=0.0.0.0`.

### Filmes: gere as relações do MovieLens uma vez

As recomendações de filmes ficam bem melhores com as relações entre filmes do [MovieLens](https://grouplens.org/datasets/movielens/32m/). Rode `make movielens` uma vez (ou use o botão em Ajustes do recomendador, na página de filmes): baixa 240 MB, treina em uns 3 minutos, guarda um arquivo de 2 MB em `dados/movielens/` e apaga o resto. Usa uns 500 MB de memória enquanto treina. O servidor nunca faz isso sozinho; sem o arquivo, recomenda só pelos outros sinais.

Nos jogos, o mesmo papel é de duas bases públicas: [Steam Video Game and Bundle Data](https://cseweb.ucsd.edu/~jmcauley/datasets.html#steam_data) (UCSD, bibliotecas inteiras) e [Game Recommendations on Steam](https://www.kaggle.com/datasets/antonkozyriev/game-recommendations-on-steam) (Kaggle, CC0, só as horas e se a pessoa recomenda). Rode `make bibliotecas` uma vez, ou use o botão em Ajustes. Baixa 680 MB, leva uns 10 minutos e não guarda os dados brutos. Detalhes em `docs/jogos.md`.

O arquivo não vem no repositório por causa da licença do MovieLens (uso não comercial, com as mesmas condições para dados derivados). Para levá-lo a outro servidor seu, copie `dados/movielens/relacoes.json.gz`.

## 4. Endereços

Tudo fica numa porta só, a **8150**. Na própria máquina, abra `http://localhost:8150`; de outro aparelho da rede, `http://<ip-da-máquina>:8150` (por exemplo `http://192.168.0.10:8150`).

| Endereço | O que é |
| --- | --- |
| `/` | Início, com as mídias disponíveis |
| `/filmes/` | Filmes: envie o `.zip` exportado do Letterboxd (Settings → Import & Export → Export your data) |
| `/animes/` | Animes: digite o seu usuário do AniList. Abas Por usuários, Por conteúdo e Novidades |
| `/mangas/` | Mangás: digite o seu usuário do AniList. Abas Recomendações e Novidades |
| `/jogos/` | Jogos: o link do seu perfil da Steam (perfil e "Detalhes de jogos" públicos). Abas Perfil, Recomendações, Continuações e Ajustes |
| `/api/saude` | Responde `{"ok":true}` quando o servidor está de pé |

Para mudar a porta, troque o primeiro número em `ports` no `docker-compose.yml` (por exemplo `"9000:8150"`).

## Seus dados

- As chaves ficam só no `.env`, que está no `.gitignore`. A página só sabe se cada chave existe, nunca o valor, e nenhuma chave aparece nos logs.
- O banco SQLite fica em `dados/recomendadores.sqlite`: o cache dos catálogos e o que você importou. Ele sobrevive a `make down` e `make clean`; para começar do zero, apague a pasta `dados/`.
- Os pedidos feitos no botão Ajustar, dos filmes, ficam em `dados/ajustes/`, um arquivo por perfil. Apagar o arquivo só zera os ajustes.
- O navegador fala só com o seu servidor. Quem chama o TMDB, o AniList, a Steam e as outras fontes é o servidor. A exceção são as capas, que vêm direto dos sites de imagem do TMDB e do AniList.

## Como recomenda

Cada mídia tem visões separadas, sem misturar métodos:

- **Filmes**: o que agradou quem gostou dos mesmos filmes que você (MovieLens), mais o seu gosto por direção, roteiro, elenco, temas, gêneros, época e país, com um peso pequeno para a nota pública. Três modos (Garantida, Normal e Arriscada) dizem quantas descobertas entram, e o botão Ajustar de cada filme pede mais, menos ou nenhuma recomendação por filme, pessoa, tema, gênero, franquia, época ou país. As medidas estão em [`docs/filmes.md`](docs/filmes.md).
- **Por conteúdo** (animes e jogos): o seu gosto por autoria, elenco, estúdios, staff, temas, tags e gêneros, medido pelas suas notas (nos jogos, pelo tempo e pelas conquistas comparados com os dos outros jogadores), mais a nota pública calibrada pelas suas.
- **Por usuários** (animes e mangás): as recomendações que os usuários do AniList fizeram para as obras de que você gostou.
- **Popularidade**: um controle igual em todas as mídias. "Equilibrado" (padrão) tira metade da vantagem que a fama dá a uma obra; "Menos conhecidos" tira toda; "Mais conhecidos" não tira nada.
- **Continuações** ficam numa aba própria: as recomendações trazem franquias novas pela primeira obra. Nos filmes e nos jogos, começa pelas franquias de que você mais gostou (ou pelas mais recentes). Filmes pelas coleções do TMDB, animes e mangás pelas relações do AniList, jogos pelo Wikidata (série e "seguido por").
- **Jogar com amigos** (jogos, aba Amigos): escolha os amigos da Steam e veja os jogos multijogador em que o grupo cabe, separados por quantas pessoas ainda não têm o jogo na conta. O amigo precisa ter o perfil e os detalhes de jogos públicos.

Os detalhes estão em [`docs/animes.md`](docs/animes.md), [`docs/jogos.md`](docs/jogos.md), [`docs/analise-motores.md`](docs/analise-motores.md) e [`docs/plano-unificacao.md`](docs/plano-unificacao.md).

## Quem fez

André idealiza, desenha, decide o conteúdo e testa. A programação é feita pelo Claude Code.

## Licença

GPL-3.0. A interface usa o [Open Design](https://github.com/AndrExAgris/OpenDesign) (cópia em `web/open-design/`, com as licenças das fontes e dos ícones) e ícones Tabler (MIT). Dados de filmes do TMDB (este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB), notas do IMDb (Information courtesy of IMDb (https://www.imdb.com). Used with permission; só uso pessoal e não comercial) e do Rotten Tomatoes pelo [OMDb](https://www.omdbapi.com) (CC BY-NC 4.0), relações entre filmes a partir do MovieLens 32M (F. Maxwell Harper e Joseph A. Konstan, 2015, *The MovieLens Datasets: History and Context*, ACM TiiS 5(4), https://doi.org/10.1145/2827872), de animes e mangás do AniList, de jogos da Steam e do SteamSpy, continuações de jogos pelo Wikidata e dublagem em português pela Dublapédia.
