# Recomendadores

Projeto único que junta os recomendadores de filmes (Letterboxd), mangás e animes (AniList) e jogos (Steam) num container Docker no servidor de casa, com um motor comum e um adaptador por mídia. O plano é `docs/plano-unificacao.md` e manda em caso de dúvida; o levantamento dos antigos é `docs/inventario.md`.

## Antes de qualquer tarefa: versão do Open Design

O projeto usa o Open Design ([AndrExAgris/OpenDesign](https://github.com/AndrExAgris/OpenDesign), clone em `../OpenDesign`) na versão gravada em `OPEN-DESIGN-VERSAO`, na raiz (hoje `2.2.0`). Regra permanente, no início de **qualquer** tarefa neste projeto, antes do que foi pedido:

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
- Migração encerrada em 17/12/2026: os recomendadores antigos foram removidos do repositório `Projetos` (o histórico deles fica no git de lá).
- Critério para passar de fase: com a mesma entrada, o novo dá recomendações iguais ou melhores que o antigo, em cerca de 1 minuto.

## Decisões (15/12/2026)

- Backend em **Node.js 24** (a maior parte do código atual e três dos quatro motores são JavaScript), **sem dependências de npm**: `node:http`, `node:sqlite`, `node:test`. Dependência nova só com motivo forte.
- Banco **SQLite** (`dados/recomendadores.sqlite`, volume do container). Não havia PostgreSQL nos repositórios.
- **Chaves de API só no `.env` do servidor** (fora do Git; no repositório só o `.env.example`). A página só sabe se a chave existe (`chavesConfiguradas`), nunca o valor; nada de chave em log.
- Porta **8150** (as outras do servidor: 8100 a 8140).
- Em aberto, para depois: acesso de outras pessoas (rede de casa, VPN ou proxy com login) e perfil cruzado entre mídias.

## Decisões depois da análise dos motores (15/12/2026, `docs/analise-motores.md`)

- Repositório AndrExAgris/Recomendadores, **público desde 17/12/2026** (pedido do André). Antes de publicar, o histórico foi conferido (nenhuma chave nem senha) e o email pessoal dos commits trocado pelo noreply do GitHub; o `user.email` deste repositório é o noreply. O README é para qualquer pessoa rodar em casa (chaves, `.env`, make e docker compose, portas). Nada de dado pessoal, chave ou banco no Git.
- Escala única de gosto de −1 a 1 (`G(nota10) = (nota − 5)/5`) no motor comum.
- **Visões separadas por mídia, sem lista "geral"**: por usuários só onde há base boa de usuários (hoje o AniList), por conteúdo nas outras. `rodarMotor` recebe `visoes`; o padrão é só `content`.
- **Popularidade** (`src/motor/popularidade.js`): mesmo controle em todas as mídias, aplicado no servidor. Regride a pontuação sobre log10(popularidade) entre os candidatos e tira (1 − κ) da inclinação: Mais conhecidos κ = 1, Equilibrado κ = 0,5 (padrão), Menos conhecidos κ = 0. Multiplicativo (sobre o log) na soma dos usuários do AniList.
- **Filmes** (substituído em 23/12/2026, ver abaixo): só por conteúdo. Sementes no `/movie/{id}/similar` (não no `/recommendations`), sem sementes negativas nem cf. Assistido sem nota usa a nota pública + a diferença média entre as suas notas e as públicas (`estimada`: pesa nos atributos, não na regressão nem nas sementes). Fora os filmes que batem por título e ano (±1) com um visto que não casou no TMDB. Franquia não começada entra pelo primeiro filme da coleção (`primeiroDaColecao`). Aba Continuações (`POST /api/filmes/continuacoes`) com as coleções do TMDB.
- **Animes** (refeito em 25/12/2026, números em `docs/animes.md`): por usuários (votos do AniList em relação ao total da obra, teto a favor, metade contra) e por conteúdo (`conteudo.js` busca, `motor.js` faz a conta: hábito, popularidade, qualidade e conteúdo em desvios da média; candidatos de um catálogo único dos 1.500 mais vistos, 30 dias de cache, baixado ao subir o servidor; uma por franquia, a primeira). A ordem vem pronta do servidor; a página só filtra. Mudança só fica se melhorar `make avaliar-animes`. Em andamento: só a nota (a da franquia, se houver); sem nota, neutro. Abandonado: sem nota vale média − 1,5; com nota, min(nota, média − 1); pela própria nota.
- **Mangás**: perfil e página próprios (`/mangas/`, mesmo HTML de `web/animes/index.html`, servido pelo alias `MESMA_PASTA` do servidor, que manda todo arquivo de `/mangas/` para `/animes/`, inclusive `app.js` e `app.css`; o tipo vem do endereço). Só por usuários.
- **Jogos** (fase 5): porte do recomendador Steam; o gosto (horas, mediana do SteamSpy, conquistas) e a pontuação ficam na página, como no antigo. A chave da Steam só no `.env` (a página não cola mais chave). Popularidade pelo controle comum (multiplicativo, sobre o log da pontuação e o log das avaliações). Continuações só pelo Wikidata (`POST /api/jogos/continuacoes`: duas consultas, a série P179 e o seguinte P156 dos seus jogos pelo P1733, depois os membros com app na Steam).
- **Continuações em todas as mídias**: filmes pelas coleções do TMDB; jogos pelo Wikidata (P179 série, P155/P156 anterior/seguinte; jogos casam pelo P1733, app da Steam). A ordem padrão (25/12/2026) é pelo gosto: a sua média na franquia (filmes) ou o maior interesse na série (jogos); "Mais recentes" é a outra opção.

## Rodada de 15 ciclos (25/12/2026)

Para não desfazer sem querer:

- O servidor comprime respostas e arquivos (gzip) e manda ETag com `no-cache`: a página nunca fica velha depois de `make update`.
- `SIGTERM` fecha o banco e sai; `make up` espera a checagem de saúde da imagem (`/api/saude`).
- "Filmes vistos" conta só o que casou com filme no TMDB; séries e episódios do Letterboxd aparecem à parte.
- Relações do AniList valem 1 dia só para obra recente ou com continuação em andamento; as demais, de 5 a 9 (`validadeRelacoes`).

## Decisões (31/12/2026)

- **Cartão de recomendação único** (`RC.obra` em `web/comum/comum.js`) para filmes, jogos, animes, mangás e Novidades: capa, título, fatos (ano, duração, formato), notas, quanto combina (anel) e "Por que combina com você". Mudança de cartão é lá, nunca numa página só. Continuações usam `RC.continuacao`.
- **Filmes, filtro de duração** (até 1h30, até 2h, até 2h30, acima de 3h ou um intervalo livre): o servidor aplica antes de `montarLista` (`lerDuracao`), para Garantida, Normal e Arriscada saírem completas. Não mexe na conta. Sem "Já vi este filme": quem viu marca no Letterboxd e importa de novo.
- **Jogos, base de relações** com duas fontes (docs/jogos.md): bibliotecas até 2017 (UCSD) e avaliações até 2022 (Kaggle, CC0), só horas e se recomenda, nunca o texto. O treino baixa 680 MB e leva uns 7 minutos. Filtro "Com quem jogar" pelas categorias da loja.
- **Animes por usuários**: teto a favor 1 e peso pela quantidade de obras suas que apontam para a mesma; nos mangás isso piorou e ficou como era.
- A lista do AniList se atualiza sozinha uma vez por dia, ao abrir a página. Os filtros voltam ao recarregar (`RC.filtrosSalvos`, na aba).
- **Jogos, aba Amigos** (`grupo.js`, `limite.js`, `limites.json`; regras em docs/jogos.md): PCGamingWiki e Co-Optimus barram programas e não devem ser contornados; o limite de jogadores vem da loja, do Wikidata, da Wikipédia e de `limites.json`. Teto só quando o texto diz o teto; na dúvida, limite desconhecido com aviso, nunca esconder o jogo.
- As páginas falam com o servidor só por `RC.servidor(midia)`. Corpo de pedido no servidor sempre por `lerPedido` (400 no que vier malformado).

## Decisões (17/12/2026)

- **Interface refeita no Open Design** sobre uma base comum, `web/comum/` (prefixo `rc-`): `comum.css` (cabeçalho, métricas, gráficos, filtros com gaveta no celular, cartão horizontal `rc-obra`), `comum.js` (`window.RC`: gráficos `barras`, `divergentes`, `colunas`, `proporcao`, painéis, métricas) e `icones.js` (Tabler, `<svg data-i="nome">`). Cada página só acrescenta o próprio `app.css` (prefixos `rf-`, `ral-`, `rj-`). A página inicial é um painel com um cartão grande por mídia (o texto vem de `MIDIAS_PAGINA`, com `descricao` e `recursos`) e mostra o último perfil importado (`GET /api/perfis`).
- **Gráficos de perfil em todas as mídias**, só com dados já importados.
- **Jogos, gosto por tags** (`web/jogos/gosto.js`, sem mais "gostou/não gostou" pelas horas): peso base = frequência da tag na biblioteca (`0,15 + 0,85·√(jogos/máximo)`, uma tag em um jogo é fraca mas positiva); tempo de jogo só soma bônus (até 0,5, pelo log do tempo sobre 2× a mediana; jogos ociosos valem 0,3) e nunca tira; tags genéricas × 0,3; normalizado para o maior peso ser 1. Tags da Steam (`GET /api/jogos/tags`, lista completa) que não aparecem na biblioteca valem −0,4. A página explica a conta no diálogo "Como o gosto é calculado" (botão nas configurações e no cabeçalho dos gráficos).
- **Animes e mangás sem nada misturado**: Novidades só usa obras do mesmo tipo como semente; os favoritos de staff do AniList (lista única da conta) só contam na mídia em que a pessoa trabalhou (`GET /api/animes/favoritos-tipo`), estúdios só nos animes; os ajustes da página (bônus de favoritos, popularidade) são guardados por tipo.
- **Cores dos gráficos** (`RC.corDe`, mesma regra em todas as mídias): nota → térmica (frio a quente); quantidade → sequencial, passos 3 a 7 pelo tamanho; partes de um todo → categórica na ordem de vizinhança; acima/abaixo de uma referência → divergente; peso ou afinidade do gosto → cor de destaque.
- **Disposição dos gráficos** (`RC.linha`): linhas de duas colunas da mesma altura; gráficos baixos se empilham para acompanhar um alto ao lado; gráfico fino (barra de proporção) vai anexado dentro de outro painel (`RC.painel({anexos})`). Ao mudar um gráfico, conferir a altura das duas colunas na captura.
- **Perfil do AniList salvo antes de 17/12/2026** (sem ano, origem e média): a página de animes e mangás recarrega sozinha do AniList ao abrir.

## Decisões (17/12/2026, segunda rodada)

- **Cores:** a pessoa escolhe nas configurações (Aparência) a cor de destaque e a cor secundária (Open Design 2.2.0, `data-secundaria`). Os ícones da página (métricas, cabeçalhos dos gráficos, sobretítulos, motivos) usam a cor de destaque (`--primaria-texto`, regra no fim de `comum.css`); a secundária fica para etiquetas e o "acima da sua média".
- **Sair do perfil** nas configurações de todas as mídias: descarrega o perfil (ele continua salvo no servidor) e grava uma marca para a página não reabrir sozinha o último perfil (`rc-filmes-saiu`, `pdl-saiu`; nos jogos, `cfg.ultimo` vazio). Nada de atalhos para as recomendações nem "Carregar outro perfil" no fim das páginas: as recomendações ficam na navegação principal. Nos filmes, a tela de entrada lista os perfis já importados (`GET /api/filmes/usuarios`).
- **Animes e mangás:** o perfil mostra os favoritos do AniList do tipo da página (`S.favs[TIPO]`) além das maiores notas.
- **Jogos:** recomendações em grade (`.rj-grade`, cartão vertical com a imagem larga da loja).
- **Livros removidos por completo** a pedido do André (a importação do Skoob dependia do Console do navegador). Um recomendador de livros, se vier, começa do zero.

## Decisões (23/12/2026): filmes refeitos

Algoritmo, pesos e medidas em `docs/filmes.md`. Vale no lugar das decisões anteriores sobre filmes.

- Motor próprio em `src/adaptadores/filmes/motor.js`: vizinhos do MovieLens, conteúdo, hábito e qualidade na mesma escala. O motor comum (`src/motor/`) ficou como estava e serve os animes; o ajuste de popularidade serve a todos.
- Sinal novo só fica se melhorar a medida (`make avaliar-filmes`); diferença de 0,02 ou menos não é melhora. Já testados e tirados: semântico e preferência aprendida em pares.
- Visto sem nota é neutro; nota do diário, resenhas e reassistidas são ignoradas; identificação exata no TMDB. Nenhuma regra por título nem bloqueio por década.
- MovieLens só por `make movielens` ou pelo botão; o servidor nunca baixa nem treina sozinho. O arquivo gerado não vai no Git (licença).
- Um botão só por filme (Ajustar), com mais, menos ou nenhuma, em `dados/ajustes/`, fora do banco e do cache.
- Notas: TMDB e IMDb entram na média; Rotten Tomatoes só aparece (OMDb, chave opcional). Não coletar notas do Letterboxd.

## Decisões (23/12/2026): jogos refeitos

Algoritmo, pesos, medidas e limites em `docs/jogos.md`. Vale no lugar das decisões anteriores sobre jogos (gosto por tags na página, tag ausente negativa, popularidade multiplicativa).

- O gosto e a pontuação saíram da página: motor próprio no servidor (`src/adaptadores/jogos/motor.js`), com a estrutura do de filmes.
- Horas não são nota: valem pelo percentil entre os jogadores do jogo (SteamSpy). Nunca aberto ou largado cedo é neutro, nunca negativo. Tempo de jogo idle pesa menos (30%).
- Conquistas são o sinal principal dos jogos da Família Steam, achados pela varredura de conquistas. Casos de teste do André: Plague Inc., Kingdoms and Castles, Cult of the Lamb, WorldBox, Potion Craft e Leaf Blower Revolution (o Goat Simulator não tem conquista feita e entra à mão).
- Recomendação principal pelo interesse histórico; "Baseado no que você joga agora" pelo atual.
- A tabela de tags por dimensão é `dimensoes.json`, para editar à mão.
- Sinal novo só fica se melhorar a medida (`make avaliar-jogos`). Já testados e tirados: embeddings, preferência em pares, semelhança jogo a jogo e os "parecidos" da loja.
- Base de bibliotecas só por `make bibliotecas` ou pelo botão; o arquivo gerado não vai no Git. Sem IGDB.

## Estrutura

```
src/servidor.js            node:http: serve web/ e a API (/api/saude, /api/midias, /api/estado, /api/tarefa e as rotas de cada mídia)
src/config.js              variáveis de ambiente (HOST, PORTA, DADOS e as chaves)
src/banco.js               SQLite: obras, ids_externos, criadores, registros, cache (com validade)
src/modelo.js              Obra, Registro, Perfil (JSDoc) e novaObra/novoRegistro com validação
src/adaptadores/contrato.js  funções do adaptador e validarAdaptador
src/adaptadores/index.js     MIDIAS_PAGINA (os 4 cartões; Mangás usa o adaptador dos animes) e o registro dos adaptadores prontos
src/motor/index.js         motor comum (escala −1 a 1, pesos por resíduo, base de qualidade, MMR, faixas, explicações)
src/motor/rodar.js         rodarMotor: as etapas em ordem para uma fonte de candidatos, uma lista por visão
src/motor/popularidade.js  ajuste de popularidade (Mais conhecidos, Equilibrado, Menos conhecidos)
src/motor/franquias.js     união de conjuntos para franquias e séries
src/util/                  ease.js (relações entre itens, filmes e jogos), ajustes.js (botão Ajustar), zip, csv, emParalelo, buscarComPrazo, tarefas em segundo plano (a página consulta /api/tarefa)
src/adaptadores/filmes/    Letterboxd + TMDB (motor.js: a conta; tmdb.js: catálogo com cache; movielens.js: treino e leitura das
                           relações; notas.js: IMDb e Rotten Tomatoes)
src/adaptadores/jogos/     Steam, loja, SteamSpy e Wikidata (steam.js: dados e cache; interesse.js: dedicação a cada jogo; motor.js: a conta;
                           bibliotecas.js: treino das relações; dimensoes.json: tags por dimensão; grupo.js: jogar com amigos;
                           limite.js e limites.json: quantas pessoas cabem)
src/adaptadores/animes/    AniList (anilist.js: fila única com 2,2 s × custo entre consultas e 429), gosto por franquias, Novidades,
                           dublagem e Dublapédia (dublapedia.js), visão por conteúdo (conteudo.js)
src/rotas/<mídia>.js       rotas /api/<mídia>/… e o registro do adaptador
web/comum/                 base das páginas (comum.css, comum.js, icones.js)
web/<mídia>/               index.html, app.js e app.css de cada mídia (o JS fora do HTML desde 17/12/2026)
ferramentas/avaliar-filmes.mjs   mede o motor de filmes escondendo 20% das notas (make avaliar-filmes)
ferramentas/avaliar-jogos.mjs    mede o motor de jogos escondendo 20% da biblioteca (make avaliar-jogos)
ferramentas/comparar-animes.mjs  paridade: roda o código antigo sem mudanças e o novo com os mesmos dados
web/                       página (Open Design em web/open-design/)
testes/                    node:test (make testes roda no Node 24 do Docker; o Node local pode ser mais velho)
```

## Como foi feito cada mídia (para as próximas fases)

- (Até 15/12/2026; desde 17/12/2026 as páginas foram refeitas sobre `web/comum/`.) A página antiga é copiada por um script de porte (fora do repositório) que troca os caminhos do Open Design para `../open-design/`, põe o botão Voltar, o rodapé de créditos e `data-od-chave="recomendadores"`, e substitui as chamadas às fontes por `api()`/`tarefa()` para o servidor. O resto da interface fica igual à antiga.
- Tarefas longas (importar, recomendar) rodam como tarefa: a rota devolve `{tarefa}` e a página consulta `/api/tarefa?id=` (a primeira vez logo, depois a cada 500 ms), mostrando a mensagem e o progresso.
- Paridade antes do commit, nos animes: `ferramentas/comparar-animes.mjs` roda o código antigo (vm) e o novo com o mesmo perfil e o mesmo cache. A de filmes saiu em 23/12/2026, com o motor novo.
- Animes: o gosto e os candidatos são próprios do adaptador (faixas pela média, uma obra por franquia, recomendações dos usuários do AniList), como no antigo e a pontuação final; na página ficam só os filtros.
- AniList (dez/2026): `Media.characters.edges.voiceActors` volta nulo; a dublagem consulta pelo personagem (`DUB_PERS_Q` e `DUB_Q`). O antigo usa a consulta velha e não acha mais dublagem.

## Código e escrita

- Português do Brasil em tudo: interface, README, comentários e identificadores.
- Créditos na interface: "Idealização e design: André". README: André idealiza, desenha, decide o conteúdo e testa; o Claude Code programa.
- Commits em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
