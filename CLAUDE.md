# Recomendadores

Projeto único que junta os quatro recomendadores (filmes/Letterboxd, mangás e animes/AniList, livros/Skoob, jogos/Steam) num container Docker no servidor de casa, com um motor comum e um adaptador por mídia. O plano é `docs/plano-unificacao.md` e manda em caso de dúvida; o levantamento dos antigos é `docs/inventario.md`.

## Antes de qualquer tarefa: versão do Open Design

O projeto usa o Open Design ([AndrExAgris/OpenDesign](https://github.com/AndrExAgris/OpenDesign), clone em `../OpenDesign`) na versão gravada em `OPEN-DESIGN-VERSAO`, na raiz (hoje `2.1.0`). Regra permanente, no início de **qualquer** tarefa neste projeto, antes do que foi pedido:

1. Atualize o clone (`git -C ../OpenDesign pull --ff-only`, se houver rede) e compare `OPEN-DESIGN-VERSAO` com `../OpenDesign/VERSION` (versionamento semântico).
2. Se a do projeto for mais antiga, leia o `../OpenDesign/CHANGELOG.md` de todas as versões depois dela e atualize:
   - reinstale a cópia, na raiz do OpenDesign: `python3 ferramentas/instalar.py web ../Recomendadores/web/open-design`
   - faça o que a seção "Nos projetos" de cada versão pede, da mais antiga para a mais nova;
   - confira: `make testes` e a página aberta no navegador;
   - grave a versão nova em `OPEN-DESIGN-VERSAO`.
3. Só depois siga com a tarefa pedida, e conte na resposta que o Open Design foi atualizado (de qual para qual versão).

Não edite `web/open-design/`: mudança no design system é feita no repositório OpenDesign.

## Ritmo combinado

- Uma fase do plano por vez. Ao fim de cada fase, parar e mostrar o resultado ao André antes de seguir.
- Os recomendadores antigos (repositório `Projetos`: `projetos-html/paginas/recomendador-filmes`, `projetos-html/paginas/recomendador-mangas-animes`, `recomendador-livros`, `recomendador-steam`) **não são mexidos** até a fase de encerramento.
- Critério para passar de fase: com a mesma entrada, o novo dá recomendações iguais ou melhores que o antigo, em cerca de 1 minuto.

## Decisões (15/12/2026)

- Backend em **Node.js 24** (a maior parte do código atual e três dos quatro motores são JavaScript), **sem dependências de npm**: `node:http`, `node:sqlite`, `node:test`. Dependência nova só com motivo forte.
- Banco **SQLite** (`dados/recomendadores.sqlite`, volume do container). Não havia PostgreSQL nos repositórios.
- **Chaves de API só no `.env` do servidor** (fora do Git; no repositório só o `.env.example`). A página só sabe se a chave existe (`chavesConfiguradas`), nunca o valor; nada de chave em log.
- **Logins (Skoob) só na memória do processo** (`src/sessoes.js`), enquanto o container estiver de pé. Nunca no banco, no disco ou no log; o teste `login fica só na memória` confere isso. Reiniciar o container = entrar de novo.
- Porta **8150** (as outras do servidor: 8100 a 8140).
- Em aberto, para depois: acesso de outras pessoas (rede de casa, VPN ou proxy com login) e perfil cruzado entre mídias.

## Decisões depois da análise dos motores (15/12/2026, `docs/analise-motores.md`)

- Repositório AndrExAgris/Recomendadores, **privado por enquanto**: o André lê o README antes e avisa quando pode ficar público (pedido de 15/12/2026; não fazer push nem tornar público antes). O README é para qualquer pessoa rodar em casa (chaves, `.env`, make e docker compose, portas). Nada de dado pessoal, chave ou banco no Git.
- Escala única de gosto de −1 a 1 (`G(nota10) = (nota − 5)/5`) no motor comum.
- **Visões separadas por mídia, sem lista "geral"**: por usuários só onde há base boa de usuários (hoje o AniList), por conteúdo nas outras. `rodarMotor` recebe `visoes`; o padrão é só `content`.
- **Popularidade** (`src/motor/popularidade.js`): mesmo controle em todas as mídias, aplicado no servidor. Regride a pontuação sobre log10(popularidade) entre os candidatos e tira (1 − κ) da inclinação: Mais conhecidos κ = 1, Equilibrado κ = 0,5 (padrão), Menos conhecidos κ = 0. Multiplicativo (sobre o log) na soma dos usuários do AniList.
- **Filmes**: só por conteúdo. Sementes no `/movie/{id}/similar` (não no `/recommendations`), sem sementes negativas nem cf. Assistido sem nota usa a nota pública + a diferença média entre as suas notas e as públicas (`estimada`: pesa nos atributos, não na regressão nem nas sementes). Fora os filmes que batem por título e ano (±1) com um visto que não casou no TMDB. Franquia não começada entra pelo primeiro filme da coleção (`primeiroDaColecao`). Aba Continuações (`POST /api/filmes/continuacoes`) com as coleções do TMDB.
- **Animes**: por usuários (o de antes, com o ajuste de popularidade) e por conteúdo (`src/adaptadores/animes/conteudo.js`: estúdio, staff, tags com rank ≥ 60 sem spoiler, gêneros; qualidade bayesiana pela média e popularidade do AniList; candidatos pelas tags, gêneros, staff e estúdios de maior peso; uma por franquia, a primeira). Em andamento: só a nota (a da franquia, se houver); sem nota, neutro. Abandonado: sem nota vale média − 1,5; com nota, min(nota, média − 1); pela própria nota.
- **Mangás**: perfil e página próprios (`/mangas/`, mesmo HTML de `web/animes/index.html`, servido pelo alias `MESMA_PASTA` do servidor, que manda todo arquivo de `/mangas/` para `/animes/`, inclusive `app.js` e `app.css`; o tipo vem do endereço). Só por usuários.
- **Jogos** (fase 5): porte do recomendador Steam; o gosto (horas, mediana do SteamSpy, conquistas) e a pontuação ficam na página, como no antigo. A chave da Steam só no `.env` (a página não cola mais chave). Popularidade pelo controle comum (multiplicativo, sobre o log da pontuação e o log das avaliações). Continuações só pelo Wikidata (`POST /api/jogos/continuacoes`: duas consultas, a série P179 e o seguinte P156 dos seus jogos pelo P1733, depois os membros com app na Steam).
- **Livros** (fase 6): porte do recomendador de livros; pesos fixos (os padrões do antigo, sem ajuste na página); "quero ler" 0,3; "lendo" só pela nota (sem nota, neutro); abandonado −0,6 ou menos pela nota. Popularidade pelo controle comum (linear, sobre o log de leitores + 5 × edições). O token do Skoob fica na memória (`sessoes.js`) para "Importar de novo"; a estante processada e as correções ficam no cache do banco (`livros:estante`, `livros:estante-bruta`, `livros:correcoes`).
- **Continuações em todas as mídias**: filmes pelas coleções do TMDB; jogos e livros pelo Wikidata (P179 série, P155/P156 anterior/seguinte; jogos casam pelo P1733, app da Steam).

## Decisões (17/12/2026)

- **Interface refeita no Open Design** sobre uma base comum, `web/comum/` (prefixo `rc-`): `comum.css` (cabeçalho, métricas, gráficos, filtros com gaveta no celular, cartão horizontal `rc-obra`), `comum.js` (`window.RC`: gráficos `barras`, `divergentes`, `colunas`, `proporcao`, painéis, métricas) e `icones.js` (Tabler, `<svg data-i="nome">`). Cada página só acrescenta o próprio `app.css` (prefixos `rf-`, `ral-`, `rj-`, `rl-`). A página inicial é um painel com um cartão grande por mídia (o texto vem de `MIDIAS_PAGINA`, com `descricao` e `recursos`) e mostra o último perfil importado (`GET /api/perfis`).
- **Gráficos de perfil em todas as mídias**, só com dados já importados.
- **Jogos, gosto por tags** (`web/jogos/gosto.js`, sem mais "gostou/não gostou" pelas horas): peso base = frequência da tag na biblioteca (`0,15 + 0,85·√(jogos/máximo)`, uma tag em um jogo é fraca mas positiva); tempo de jogo só soma bônus (até 0,5, pelo log do tempo sobre 2× a mediana; jogos ociosos valem 0,3) e nunca tira; tags genéricas × 0,3; normalizado para o maior peso ser 1. Tags da Steam (`GET /api/jogos/tags`, lista completa) que não aparecem na biblioteca valem −0,4. A página explica a conta na caixa "Como o gosto é calculado".
- **Animes e mangás sem nada misturado**: Novidades só usa obras do mesmo tipo como semente; os favoritos de staff do AniList (lista única da conta) só contam na mídia em que a pessoa trabalhou (`GET /api/animes/favoritos-tipo`), estúdios só nos animes; os ajustes da página (bônus de favoritos, popularidade) são guardados por tipo.
- **Skoob atrás do Cloudflare** (constatado em 17/12/2026): qualquer pedido que não venha de um navegador recebe 403 com `cf-mitigated: challenge`, inclusive a página inicial; senha e token não funcionam a partir do servidor. Não tentar contornar a proteção. O caminho padrão é a **importação por arquivo**: um comando colado no Console do Skoob (no navegador da pessoa, já logada) lê a estante pela API do site e o trecho da página de cada edição (`__pagina`: título, título original, ISBN) e baixa `estante-skoob.json`; a página envia o arquivo para `POST /api/livros/importar-arquivo`. Senha e token continuam na página (se o Skoob voltar a aceitar), com mensagem clara quando o Cloudflare bloqueia. `SKOOB_EMAIL` no `.env` só preenche o email.
- **Cores dos gráficos** (`RC.corDe`, mesma regra em todas as mídias): nota → térmica (frio a quente); quantidade → sequencial, passos 3 a 7 pelo tamanho; partes de um todo → categórica na ordem de vizinhança; acima/abaixo de uma referência → divergente; peso ou afinidade do gosto → cor de destaque.
- **Disposição dos gráficos** (`RC.linha`): linhas de duas colunas da mesma altura; gráficos baixos se empilham para acompanhar um alto ao lado; gráfico fino (barra de proporção) vai anexado dentro de outro painel (`RC.painel({anexos})`). Ao mudar um gráfico, conferir a altura das duas colunas na captura.
- **Perfil do AniList salvo antes de 17/12/2026** (sem ano, origem e média): a página de animes e mangás recarrega sozinha do AniList ao abrir.

## Estrutura

```
src/servidor.js            node:http: serve web/ e a API (/api/saude, /api/midias, /api/estado, /api/tarefa e as rotas de cada mídia)
src/config.js              variáveis de ambiente (HOST, PORTA, DADOS e as chaves)
src/banco.js               SQLite: obras, ids_externos, criadores, registros, cache (com validade)
src/modelo.js              Obra, Registro, Perfil (JSDoc) e novaObra/novoRegistro com validação
src/sessoes.js             logins temporários em memória
src/adaptadores/contrato.js  funções do adaptador e validarAdaptador
src/adaptadores/index.js     MIDIAS_PAGINA (os 5 cartões; Mangás usa o adaptador dos animes) e o registro dos adaptadores prontos
src/motor/index.js         motor comum (escala −1 a 1, pesos por resíduo, base de qualidade, MMR, faixas, explicações)
src/motor/rodar.js         rodarMotor: as etapas em ordem para uma fonte de candidatos, uma lista por visão
src/motor/popularidade.js  ajuste de popularidade (Mais conhecidos, Equilibrado, Menos conhecidos)
src/motor/franquias.js     união de conjuntos para franquias e séries
src/util/                  zip, csv, emParalelo, buscarComPrazo, tarefas em segundo plano (a página consulta /api/tarefa)
src/adaptadores/filmes/    Letterboxd + TMDB (tmdb.js: catálogo com cache, notas externas pelo Wikidata)
src/adaptadores/jogos/     Steam, SteamSpy e Wikidata (steam.js: chamadas, cache, catálogo de versões para o Steam Family, continuações)
src/adaptadores/livros/    Skoob (skoob.js: login, estante, página da edição) e obras.js (Open Library, Wikidata, casamento, perfil, candidatos)
src/adaptadores/animes/    AniList (anilist.js: fila única com 2,2 s × custo entre consultas e 429), gosto por franquias, Novidades,
                           dublagem e Dublapédia (dublapedia.js), visão por conteúdo (conteudo.js)
src/rotas/<mídia>.js       rotas /api/<mídia>/… e o registro do adaptador
web/comum/                 base das páginas (comum.css, comum.js, icones.js)
web/<mídia>/               index.html, app.js e app.css de cada mídia (o JS fora do HTML desde 17/12/2026)
ferramentas/comparar-*.mjs paridade: roda o código antigo sem mudanças e o novo com os mesmos dados
web/                       página (Open Design em web/open-design/)
testes/                    node:test (make testes roda no Node 24 do Docker; o Node local pode ser mais velho)
```

## Como foi feito cada mídia (para as próximas fases)

- (Até 15/12/2026; desde 17/12/2026 as páginas foram refeitas sobre `web/comum/`.) A página antiga é copiada por um script de porte (fora do repositório) que troca os caminhos do Open Design para `../open-design/`, põe o botão Voltar, o rodapé de créditos e `data-od-chave="recomendadores"`, e substitui as chamadas às fontes por `api()`/`tarefa()` para o servidor. O resto da interface fica igual à antiga.
- Tarefas longas (importar, recomendar) rodam como tarefa: a rota devolve `{tarefa}` e a página consulta `/api/tarefa?id=` a cada 500 ms, mostrando a mensagem e o progresso.
- Paridade antes do commit: `ferramentas/comparar-filmes.mjs` e `comparar-animes.mjs` rodam o código antigo (vm) e o novo com o mesmo perfil e o mesmo cache. Livros (15/12/2026, estante de teste com 20 livros): mesmos casamentos e mesmo top 20 do antigo. Até 14/12/2026: filmes 30/30 iguais; animes e mangás, mesmos candidatos e pontuações. Desde as decisões de 15/12/2026 o novo difere de propósito, e o `comparar-filmes` mostra as duas listas lado a lado (em comum no top 30: 16). Rodar: `docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/app:ro -v "$PWD/dados":/dados -v <motor.js antigo>:/antigo/motor.js:ro --env-file .env -e DADOS=/dados -w /app node:24-alpine node ferramentas/comparar-filmes.mjs <usuário> /antigo/motor.js`.
- Animes: o gosto e os candidatos são próprios do adaptador (faixas pela média, uma obra por franquia, recomendações dos usuários do AniList), como no antigo; a pontuação final (popularidade e criadores favoritos) e os filtros ficam na página.
- AniList (dez/2026): `Media.characters.edges.voiceActors` volta nulo; a dublagem consulta pelo personagem (`DUB_PERS_Q` e `DUB_Q`). O antigo usa a consulta velha e não acha mais dublagem.

## Código e escrita

- Português do Brasil em tudo: interface, README, comentários e identificadores.
- Créditos na interface: "Idealização e design: André". README: André idealiza, desenha, decide o conteúdo e testa; o Claude Code programa.
- Commits em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
