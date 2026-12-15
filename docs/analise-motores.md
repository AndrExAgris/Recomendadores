# Análise dos motores de recomendação antigos

Este documento analisa os quatro recomendadores antigos como estão hoje no repositório Projetos (commit 0340915). Os caminhos são:

- Filmes: `projetos-html/paginas/recomendador-filmes`, arquivos `motor.js` e `index.html`.
- Mangás e animes: `projetos-html/paginas/recomendador-mangas-animes/index.html`.
- Jogos: `recomendador-steam/web/app.js` e `servidor.py`.
- Livros: `recomendador-livros`, arquivos `obras.py` e `web/app.js`.

É só análise: nada foi mudado. Os motores de filmes e de animes que já estão no Recomendadores (fases 3 e 4) são portes fiéis destes. Com os mesmos dados, dão o mesmo resultado, então tudo o que está escrito aqui vale também para eles.

Nas fórmulas, `nota10` é a nota na escala de 0 a 10, e `limitar(x, a)` corta x no intervalo de −a a +a.

---

## 1. Filmes (Letterboxd + TMDB)

O motor prevê a nota que você daria a cada filme. Ele não mede só a semelhança com o que você já viu.

### 1.1 Dados

**Do usuário:** o `.zip` da exportação do Letterboxd.
- `ratings.csv`: notas de 0,5 a 5, multiplicadas por 2 (escala de 0 a 10).
- `likes/films.csv`: os curtidos.
- `profile.csv`: os 4 favoritos.
- `watched.csv`, `diary.csv` e `watchlist.csv`.
- A pasta `deleted/` é ignorada.

**Ligação com o TMDB:** cada título do Letterboxd é procurado no TMDB pelo título e pelo ano.
- Aceita se o título em inglês ou o original bater e o ano estiver a no máximo 1 de distância.
- Também aceita título curto contra título com subtítulo ("Glass Onion" contra "Glass Onion: A Knives Out Mystery"), mas nunca para documentários nem para filmes com poucos votos.
- O que não casa fica numa lista de não encontrados.

**Catálogo:** o TMDB. De cada filme, guarda:
- nota média `va` e número de votos `vc`;
- direção (até 3), roteiro (até 4), produção (até 4), trilha (até 2) e fotografia (até 2);
- elenco (até 8, sem "self"), até 25 palavras-chave, gêneros, coleção e países.

**Notas externas:** IMDb, Rotten Tomatoes e Metacritic, pelo Wikidata e pelo agregador do IMDb. Servem só para exibir e para o filtro "nota mínima": não entram na previsão.

**Feedback guardado (por usuário):**
- "Já vi": com nota opcional, entra no histórico.
- "Mais assim": vira semente positiva.
- "Não me interessa": sai da lista e pesa contra os atributos do filme.

### 1.2 Perfil de gosto

**Passo 1. Histórico** (`prepararHistorico`)

1. Junta duplicatas e coletâneas.
   - Condições: mesmo diretor principal, um título começa com o outro (6 letras ou mais), anos a no máximo 1 de distância, coleções diferentes no TMDB, e o resto do título não começa com número, algarismo romano, "part", "chapter" ou "vol".
   - Exemplo: "Henry Sugar" e "Henry Sugar and Three More".
   - A nota vira a média das duas; curtido e favorito somam.
2. Calcula a média do usuário: `media10` = média das notas ×2, ou 6,5 se não houver notas.
3. Calcula a nota com bônus de cada filme:
   - `rb = nota10`;
   - se não tiver nota mas for curtido ou favorito, `rb = media10`;
   - curtido soma `+1,0 × ajuste "bonus"`; favorito soma `+1,5 × bonus`;
   - filme sem nota, sem curtida e sem favorito **não entra** no modelo. Isso vale para "assistido" sem nota.
4. Calcula a nota centrada `rc = rb − media10`, que serve para escolher as sementes. Curtido tem `rc ≥ 0,5` e favorito `rc ≥ 1,0`.

**Passo 2. Linha de base: quanto a qualidade pública explica a sua nota**

- Qualidade bayesiana de cada filme: `q = (vc·va + 300·6,5) / (vc + 300)`. Com poucos votos, a nota é puxada para 6,5.
- Regressão linear `nota10 ≈ a + β·q`, só com notas puras (sem bônus).
  - Com menos de 30 notas, β é puxado para 0,5: `β = (n·β_ols + 20·0,5) / (n + 20)`.
  - O ajuste "qualidade" multiplica β (de 0,5 a 1,5).
  - Com menos de 3 notas: β = 0,5 e a = média − 0,5·6,5.

**Passo 3. Pesos dos atributos pelo resíduo**

- Resíduo de cada filme: `e = rb − (a + β·q)`, ou seja, o quanto você gostou além do que a qualidade previa. Curtido tem `e ≥ 0,25` e favorito `e ≥ 0,5`.
- Cada atributo de cada grupo acumula os resíduos dos filmes em que aparece. Os grupos são:

| Grupo | Atributos | k (encolhimento) | Peso do grupo |
|---|---|---|---|
| autor | direção, roteiro, produção, trilha e fotografia juntos ("assinatura") | 3 | 1,0 |
| elenco | os 5 primeiros do elenco | 4 | 0,6 |
| kw | palavras-chave do TMDB | 5 | 0,8 |
| genero | gêneros | 15 | 0,3 |
| colecao | coleção/franquia | 2 | 0 (não pontua) |

- Peso de cada atributo: `w = Σe / (n + k)`. Com poucos filmes, o peso fica perto de zero.
- As palavras-chave são multiplicadas ainda por um IDF calculado no seu histórico: `log(N/n) / log(N)`. Um tema que aparece em tudo pesa menos.
- Cada filme marcado "Não me interessa" soma `e = −0,5` a todos os atributos dele.

### 1.3 Candidatos (custo fixo, até 400 detalhes)

**Sementes positivas:**
- Os favoritos, mais os filmes de maior `rc > 0`, até 40 no total.
- Peso de cada uma: `min(max(rc, 0,1), 3)`.
- Cada "Mais assim" entra com peso igual ao desvio das notas.

**Sementes negativas:** os 15 filmes de menor `rc < 0` que não foram curtidos. Peso: `max(rc, −3)`.

**Fontes de candidatos:**
1. **Recomendações do TMDB** de cada semente (a 1.ª página, cerca de 20 filmes).
   - Sinal colaborativo: `cf += peso_semente / log2(posição + 2)`.
   - `apoio` conta quantas sementes positivas trouxeram o filme.
2. **Filmografias** das 15 pessoas de maior peso (`w > 0` e 2 filmes ou mais).
   - Gente de autoria: os filmes em que dirigiu, escreveu, produziu, compôs ou fotografou.
   - Atores: os filmes em que estão entre os 9 primeiros do elenco.
3. **Temas:** os filmes mais votados de cada uma das 10 palavras-chave de maior peso.

**Corte e pré-seleção:**
- Corte de obscuridade: fica de fora o filme com menos votos que o percentil 10 dos votos dos filmes que você já viu (ajuste "obscuridade").
- Pré-nota barata: `pre = q + 0,4·ln(1 + nº de fontes) + 0,3·max(0, cf)`.
- Entram os 400 melhores, e os que têm `apoio ≥ 2` entram sempre. Só desses 400 se buscam os detalhes.

### 1.4 Pontuação e ordenação

Para cada candidato:

- Base: `b = a + β·q`.
- Contribuição dos atributos, para cada grupo ligado nos filtros (autor, elenco, kw, gênero):
  - pega o atributo do filme com maior `|w|` e soma 0,25 × os outros;
  - limita a ±1,5 e multiplica pelo peso do grupo;
  - o total é limitado a ±2,5.
- Penalidade de qualidade baixa: `pen = 0,5 × max(0, 6 − q)²`.
- **Nota prevista:** `pred = b + atributos − pen`.
- Sinal colaborativo normalizado: `cfz = limitar((cf − média) / desvio, 2,5)`, calculado entre os candidatos.

**Três abas, três ordenações:**

| Aba | Quem entra | Ordem |
|---|---|---|
| Por conteúdo | todos | `pred` |
| Por usuários | só `apoio ≥ 2` | `b − pen + α·cfz` (α = ajuste "alfa", 1,0) |
| Geral | todos | `pred + 0,4·cfz` |

Depois, a mesma diversificação nas três:

- **MMR nos 150 primeiros** com λ = 0,7. O critério de escolha é `0,7·nota_normalizada − 0,3·máx_similaridade` com os já escolhidos.
  - Similaridade = `0,5·Jaccard(autoria) + 0,2·Jaccard(elenco) + 0,2·Jaccard(temas) + 0,1·Jaccard(gêneros)`.
- **Travas no top 20:** no máximo 2 por diretor e 1 por coleção. O que passa da trava vai para depois do top 20.
- **Faixas de descoberta:** com exploração 0,3, cerca de 6 dos 20 primeiros.
  - "Descoberta" (cerca de 4): `cfz > 0,5`, atributos < 0,4 e q ≥ 7. São filmes que os outros apontam, mas que fogem do seu perfil.
  - "Fora da bolha" (cerca de 2): q ≥ 7,5, gênero ou temas que você quase não viu, nenhum gênero ou tema com peso negativo.
  - Elas entram intercaladas: uma a cada 3 da lista principal.

**Explicação:** os até 3 grupos com contribuição de 0,12 ou mais. Cada um mostra o atributo ("Assinatura: Denis Villeneuve"), quantos filmes seus o têm e, se o melhor exemplo for favorito ou curtido, "porque X é um dos seus favoritos".

**Ordens alternativas:** a página também ordena por média das notas externas, por mais novos ou por mais antigos.

### 1.5 Filtros e exclusões

- Saem os filmes já vistos (pelo id do TMDB) e os "Já vi" e "Não me interessa" do feedback.
- Watchlist: aparece com selo (padrão) ou sai, pelo ajuste.
- **Continuações:** candidato de uma coleção da qual você já viu algum filme sai das três abas e vai para a lista **Franquias**.
  - Nessa lista, a nota é `b + limitar(média dos resíduos da coleção, 1,5) − pen`.
- Curtas (menos de 40 min) saem por padrão.
- Filtros da página: gêneros (incluir/excluir), década, idioma original, nota externa mínima, busca por título, "não lançados" e "ocultos".

### 1.6 Pontos fracos

1. **Não há colaborativo de verdade.** O "por usuários" usa as recomendações do TMDB: uma lista item-a-item, opaca, cortada em cerca de 20 por filme. Não existe "pessoas com gosto parecido com o seu".
2. **Alcance limitado pelas fontes.** Um filme só pode aparecer se vier das recomendações de 40 sementes, das filmografias de 15 pessoas ou de 10 temas. Bons filmes fora dessas portas nunca entram, e o teto de 400 detalhes corta mais.
3. **Modelo aditivo e simples.** Um peso por atributo, sem interação: gostar de terror do diretor X não é o mesmo que gostar de X e de terror.
   - Palavras-chave do TMDB são ruidosas e desiguais entre filmes (há filmes com 0 e filmes com 25).
   - O elenco usa só os 5 primeiros creditados.
4. **Desperdiça sinais.** Filme assistido sem nota, sem curtida e sem favorito não pesa nada. A watchlist não é usada como sinal de interesse. A data em que você viu não importa (gosto antigo pesa igual ao atual). Rever não pesa.
5. **Hiperparâmetros fixos e escolhidos à mão:** k de cada grupo, pesos dos grupos, 300 votos, 6,5, λ, limites de 1,5 e 2,5, penalidade abaixo de 6. A avaliação offline (watchlist no top 50 e hold-out de 15%) existe, mas não ajusta nada sozinha.
6. **Junção de duplicatas por heurística de título.** Pode juntar o que não devia e deixar passar edições com títulos diferentes.
7. **Franquias pela coleção do TMDB**, que é incompleta (muitas sequências não estão em coleção) e não distingue spin-off de sequência.
8. **A penalidade quadrática abaixo de q = 6** derruba filmes de nicho com poucos votos, apesar do encolhimento já feito.

---

## 2. Mangás e animes (AniList)

O motor soma "quem gostou disto também indicou aquilo" dos usuários do AniList, a partir das obras de que você gostou, e mostra uma obra por franquia.

### 2.1 Dados

**Do usuário:** a lista pública do AniList, separada em anime e mangá.
- Status: COMPLETED, CURRENT, PLANNING, PAUSED, DROPPED, REPEATING.
- Nota de 0 a 10 com decimais (0 = sem nota).
- As listas personalizadas são ignoradas.
- Favoritos: obras, pessoas (staff) e estúdios.

**Catálogo:** o AniList. De cada obra, usa:
- formato, status, episódios ou capítulos, país, se é +18;
- nota média (0 a 100) e popularidade (quantos têm na lista);
- gêneros e tags (com rank), estúdio principal, 4 pessoas principais e data.

**Recomendações dos usuários:** de cada obra, as 15 mais votadas, ordenadas pelo saldo de votos.

**Relações:** PREQUEL, SEQUEL, PARENT e SIDE_STORY, só entre obras do mesmo tipo. Servem para montar as franquias.

### 2.2 Perfil de gosto (`buildSeeds`)

1. **Média do usuário:** média das notas daquele tipo. Com menos de 30 notas, fica **fixa em 6,5**.
2. **Franquias:** união de conjuntos pelas relações acima. A **nota da franquia** é a média das suas notas em todas as obras dela.
3. **Nota de cada obra:** usa a nota da franquia, não a da própria obra. Sem nota, usa a sua média. Se a obra for favorita, soma o **bônus de favorito** (padrão +1,5, ajustável).
4. **Quem entra na base:**
   - obras com nota;
   - favoritos;
   - em andamento ou relendo (CURRENT/REPEATING);
   - completas sem nota, só se ligar "Usar completos sem nota";
   - favoritos que nem estão na lista.
   - PLANNING, PAUSED e DROPPED sem nota **não entram**.
5. **Classe e peso de cada obra** (m = média):

| Classe | Condição | Peso |
|---|---|---|
| boa | nota ≥ m + 1 | `2 + 0,75·(nota − m − 1)` |
| neutra | entre as duas | `1` |
| ruim | nota ≤ m − 1 | `−(1 + 0,5·(m − 1 − nota))` |

   Exemplo com m = 7: nota 10 pesa 3,5; nota 8 pesa 2; nota 7 pesa 1; nota 4 pesa −2.

6. **Divisão pela franquia:** o peso é dividido pelo número de obras da mesma franquia na base. Assim, uma franquia com 8 temporadas pesa como uma obra só.

### 2.3 Candidatos

1. **Agregação** (`aggregate`): para cada obra da base e cada recomendação dela, `raw += peso × log2(2 + votos)`.
   - Recomendações com saldo negativo e de outro tipo são ignoradas.
   - Quem tem `raw ≤ 0` sai.
   - A lista `from` guarda as obras da base que empurraram para cima: é a explicação.
2. **Uma obra por franquia** (`agruparFranquias`), sobre os 400 maiores `raw`:
   - carrega as relações e sobe até 4 passos na direção das obras mais antigas;
   - junta tudo por união de conjuntos;
   - a nota da franquia é o **maior** `raw` entre os candidatos dela;
   - **franquia que você já começou sai.** Conta como começada se tiver qualquer obra COMPLETED, CURRENT, REPEATING, PAUSED ou DROPPED. Ela volta se ligar "mostrar completos" ou "mostrar abandonados";
   - **representante:** a obra mais antiga que você não viu, preferindo os formatos marcados e uma série (TV, ONA, TV_SHORT) que comece até 18 meses depois da primeira obra (para não mostrar um filme ou OVA solto no lugar da série).

### 2.4 Pontuação final e ordenação (na página, `filtered`)

Fórmula:

```
final = raw × (0,75 + 0,5 × nota_média/100) × (1 + 0,15 × min(2, pessoas e estúdios favoritos na obra))
```

- A nota média do AniList multiplica de 0,75 (nota 0) a 1,25 (nota 100).
- Cada pessoa ou estúdio favorito que aparece na obra soma 15%, até 30%.
- Ordens alternativas: nota média, popularidade e mais novos.
- **Explicação:** "Por causa de X, Y e Z (+n)", com as obras da base que mais contribuíram.

### 2.5 Filtros e exclusões

- Obras na lista: PLANNING aparece com o selo "Nos seus planejados" (padrão ligado); completas e abandonadas só se ligar.
- Favoritos que não estão na lista não aparecem.
- Filtros:
  - formato, país, +18, situação (completa ou em lançamento);
  - gêneros e tags: para incluir, a tag precisa ter rank ≥ 50; para excluir, rank ≥ 60;
  - anos, tamanho em episódios ou capítulos, nota média mínima;
  - popularidade: "joia" (pouco popular e nota ≥ 70) ou "popular".
- **Dublagem** (só animes):
  - pelo AniList: algum personagem tem dublador no idioma;
  - em português, também pelo banco da Dublapédia;
  - confere só os candidatos que passaram nos outros filtros, na ordem do ranking, até encher a página.
  - **Hoje está quebrada no antigo:** o AniList passou a devolver os dubladores nulos nessa consulta. O novo consulta pelo personagem.
- **Novidades** (aba à parte): continuações (SEQUEL), e opcionalmente prequels, histórias paralelas, spin-offs, OVAs e filmes, das obras que você completou e que ainda não estão na sua lista (ou estão só como planejadas). Divididas em "já lançadas" e "anunciadas".

### 2.6 Pontos fracos

1. **Um sinal só.** Tudo vem das recomendações dos usuários do AniList (15 por obra).
   - Não há modelo de conteúdo: gêneros, tags, estúdio e staff só filtram (e os favoritos dão bônus).
   - Obra que ninguém indicou a partir das suas fica invisível.
   - Não aprende "você gosta de tal estúdio" com as suas notas; só com os favoritos que você marcou à mão.
2. **Favorece obras populares.** `raw` é uma soma: quanto mais obras suas recomendam uma obra, maior ela fica, e obras populares estão nas recomendações de tudo.
   - Não há normalização pela popularidade nem pelo tamanho da lista de recomendações.
   - O multiplicador da nota média ainda favorece as bem avaliadas.
   - O único contrapeso é o filtro "joia", que é um corte e não um ajuste.
3. **Classes grosseiras.**
   - Tudo entre m − 1 e m + 1 vale 1: um 6,5 e um 8 com média 7,3 pesam igual.
   - Com menos de 30 notas a média é fixa em 6,5, mesmo para quem dá 9 para tudo.
   - A nota da franquia mistura temporadas: uma 1.ª temporada nota 10 e uma 3.ª nota 4 viram duas obras de nota 7.
4. **Sinais desperdiçados.**
   - DROPPED sem nota não conta contra.
   - PLANNING não conta como interesse.
   - Progresso (parou no ep. 2 de 24), data e releitura não entram.
   - Anime e mangá são perfis separados: quem ama o anime de uma obra não leva isso para o mangá, e o contrário.
5. **Neutras empurram.** Peso 1 é positivo: uma obra mediana ainda puxa as recomendações dela para cima.
6. **Pouca diversidade.** A única é uma obra por franquia. Não há MMR nem trava por estúdio ou autor, então o topo pode ter 10 dramas escolares parecidos.
7. **Negativos fracos.** Uma obra ruim só tira pontos se as recomendações dela coincidirem com as das boas.
8. **Lento na primeira vez:** de 45 s a 1,5 min, pelo limite de 30 consultas por minuto do AniList. Depois, o cache resolve.
9. **Explicação rasa:** só "por causa de"; não diz por que a obra combina (gênero, estúdio).

---

## 3. Jogos (Steam), resumo

**Dados:**
- Biblioteca da Steam: jogos e minutos jogados.
- Conquistas de cada jogo e a % global de cada conquista.
- Mediana de tempo dos jogadores (SteamSpy).
- Tags da loja e avaliações positivas e negativas.
- Lista de desejos e biblioteca compartilhada (Steam Family).
- "Inferidos": outras edições do mesmo jogo. Um jogo com o mesmo nome base (sem "Special Edition", "GOTY" etc.) em que você tem conquista conta como jogado.

**Gosto de cada jogo, de −1 a 1** (média ponderada de três sinais; se um faltar, os outros dividem o peso):
- **Horas totais (50%):** `log2(min/60) / 7,6`, limitado a ±1. 1 h é neutro e cerca de 200 h é o máximo. Menos de 10 min conta como −0,6.
- **Tempo contra a mediana (30%):** `(log2(min/mediana) + 1) / 3`, limitado a ±1. Metade da mediana dá 0 e 4× a mediana dá 1.
- **Conquistas (20%):** ignora as que 60% ou mais dos jogadores têm.
  - Fórmula: `0,6 × fração feita + 0,4 × raridade da mais rara`. Tudo feito vale 1.
  - Com 5 relevantes ou mais e menos de 10% feitas, fica negativo (até −0,5).
- Jogos idle têm o máximo de 0,4.

**Perfil:** cada jogo vira um vetor com as suas 20 tags principais.
- Cada tag vale `√(votos/máx)`; tags genéricas ("Indie", "Singleplayer"…) valem 0,3 disso.
- Perfil = soma de `gosto × vetor × peso(horas)`. Desgosto conta pela metade.
- O perfil é normalizado para que a maior tag valha 1.

**Candidatos:**
- Os jogos mais conhecidos de cada uma das 10 tags (não genéricas) mais fortes do perfil, pelo SteamSpy.
- Com 50 avaliações ou mais.
- Pré-ordenados por `soma dos pesos das tags que trouxeram o jogo × (0,35 + 0,65·Wilson)`. Ficam os 250 primeiros, mais a lista de desejos.

**Pontuação:**
- Afinidade `af` = média do perfil ponderada pelo vetor de tags do candidato.
- `nota = max(af, 0) × (0,35 + 0,65·Wilson) × (1 + α·(pop − 0,5))`.
  - Wilson = limite inferior de Wilson das avaliações positivas, com z = 1,64.
  - `pop = log10(avaliações + 1) / 5` (100 mil avaliações dão 1).
  - α: −0,5 (nicho), 0,3 (equilibrado) ou 1 (consagrados).
- Explicação: as 3 tags não genéricas que mais contribuíram.

**Filtros e exclusões:**
- Saem os possuídos, os da família e os inferidos.
- Saem trilhas sonoras, demos, playtests, SDKs e artbooks (por expressão regular no nome).
- Mínimo de 200 avaliações e 80% de positivas.
- Mostra 48. A lista de desejos fica numa aba à parte, ordenada pelo mesmo critério.

**Pontos fracos:**
- Só conteúdo (tags); nada colaborativo.
- As tags da Steam são amplas, e as buscas por tag trazem sempre os mesmos jogos populares.
- Não há diversidade nem tratamento de franquia (Dark Souls II e III podem ocupar o topo).
- Horas são um sinal enviesado: jogos curtos e ótimos parecem medianos, e multiplayer infinito parece amado.
- O perfil só termina depois de buscar a mediana de cada jogo (fase 2), o que atrasa a primeira recomendação.

---

## 4. Livros (Skoob + Open Library + Wikidata), resumo

**Dados:**
- Estante do Skoob, com login: título, autor, nota de 1 a 5, estante (lido, relendo, lendo, quero ler, abandonado) e o ISBN e o título original de cada edição.
- Cada livro é casado com uma **obra** da Open Library (uma chave para todas as edições e traduções), em ordem: ISBN → título com autor → Wikidata. As correções manuais valem antes de tudo.
- Wikidata: título em português, gêneros e a ordem das séries ("seguido por").

**Peso de cada livro:**
- Abandonado: −0,6.
- Quero ler: +0,1.
- Com nota: `min(1, (nota − 2,8)/2,2)`, com +0,2 se for releitura. 5 estrelas dá 1; 3 dá 0,09; 1 dá −0,82.
- Sem nota: lido 0,3, relendo 0,8, lendo 0,35.

**Perfil:** afinidade por traço, `Σpeso / (n + k)`, em seis componentes:
- autor (k = 2), gênero (2), assuntos da Open Library (2), ambientação (lugar e época da história, 2), década de publicação (3) e faixa de páginas (3).

**Candidatos:**
- Buscas na Open Library, ordenadas por "readinglog" (quantos leitores):
  - os 16 assuntos mais fortes (100 por busca);
  - os 8 gêneros mais fortes (100 por busca);
  - os 6 autores mais fortes (30 por busca).
- Uma prévia barata escolhe 500, que vão ao Wikidata buscar título em português e gênero.

**Pontuação:**
- Cada componente vai de −1 a 1.
  - Assuntos, ambientação e gênero: soma das 3 maiores afinidades positivas ÷ 3.
  - Autor, época e tamanho: a maior afinidade.
  - Todos: mais 0,5 × a pior negativa.
  - Depois, cada componente é dividido pelo maior valor entre os candidatos.
- Popularidade: `log10(leitores + 5·edições + 1) + (nota − 3,5)`, normalizada de 0 a 1.
- **Nota final:** média ponderada dos componentes com os pesos da página: gênero 2, assuntos 1, autor 0,5, ambientação 0,5, época 0,5, tamanho 0, popularidade 1. Cada peso é ajustável (desligado, pouco, normal, muito).
- Explicação: os 2 componentes que mais contribuíram ("Gênero: fantasia", "De X, que você já leu").

**Filtros e exclusões:**
- Saem as obras já na estante: pela chave da Open Library, pelo Wikidata, pelo título-base com autor e pelo título em português.
- Saem edições especiais, boxes e coletâneas de autores já lidos.
- Filtros: autores novos ou conhecidos, ano mínimo, páginas máximas e um limite por autor (que mantém os mais populares de cada um).
- **Séries:** lista à parte com o próximo livro de cada série que você leu ou está lendo, pelo "seguido por" do Wikidata.

**Pontos fracos:**
- Só conteúdo, e os assuntos da Open Library são muito ruidosos (genéricos, em várias línguas, com rótulos de biblioteca).
- A normalização pelo máximo do lote faz a nota depender de quem mais está na lista.
- A ordem por "readinglog" puxa sempre os clássicos em inglês.
- Não há colaborativo (o Skoob não tem API pública disso).
- O casamento de edições é frágil, e o login no Skoob é necessário.

---

## 5. Comparação

### 5.1 O que os quatro têm em comum

- **Pesos por atributo com encolhimento** (`soma / (n + k)`) aparecem em filmes, livros e, de outro jeito, nos jogos (o perfil de tags). É a mesma ideia: quanto você gosta de cada autor, tema ou tag, sem confiar em quem aparece uma vez só.
- **Nota do usuário convertida para uma escala de gosto com sinal:**
  - filmes: resíduo sobre a linha de base;
  - animes: classes em torno da média;
  - jogos: de −1 a 1 por horas e conquistas;
  - livros: de −0,6 a 1 pela estante e pela nota.
- **Gerar candidatos a partir dos traços mais fortes:** temas e pessoas nos filmes; tags nos jogos; assuntos, gêneros e autores nos livros; obras da base nos animes. Depois, cortar num número fixo antes de buscar detalhes (400, 400, 250 e 500).
- **Qualidade pública como multiplicador ou base:** bayesiana nos filmes, nota média nos animes, Wilson nos jogos, nota e leitores nos livros.
- **Exclusão do que já foi consumido** pela obra canônica (id do TMDB, franquia, appid com edições, obra da Open Library).
- **Continuações tratadas à parte:** Franquias (filmes), Novidades (animes) e Séries (livros). Nos jogos, não há.
- **Explicação** por atributo ou por obra de origem.
- Cache local das fontes e progresso por etapas.

### 5.2 O que é diferente em cada um

- **Filmes** é o único que **prevê a nota** e separa "qualidade pública" de "gosto pessoal" (o resíduo). Também é o único com MMR, travas, faixas de descoberta, feedback e avaliação offline.
- **Animes** é o único em que o **colaborativo é o motor principal**, e em que a franquia define tanto o gosto (nota da franquia) quanto o candidato (uma por franquia).
- **Jogos** é o único com **sinal implícito** (horas, conquistas e mediana dos outros jogadores) em vez de nota, e com controle explícito de nicho contra consagrados.
- **Livros** é o único com **pesos de componente que o usuário ajusta** e com normalização de cada componente de 0 a 1.

### 5.3 Tabela lado a lado

| | Filmes | Mangás e animes | Jogos | Livros |
|---|---|---|---|---|
| **Fonte do usuário** | Exportação do Letterboxd (.zip) | Lista pública do AniList | Biblioteca, conquistas e desejos da Steam (chave) | Estante do Skoob (login) |
| **Catálogo** | TMDB (+ Wikidata e IMDb para exibir) | AniList | Loja da Steam + SteamSpy (+ Wikidata para edições) | Open Library + Wikidata |
| **Sinais de gosto** | Nota (×2), curtido +1, favorito +1,5, feedback | Nota (média da franquia), favorito +1,5, em andamento | Horas 50%, horas/mediana 30%, conquistas 20% | Nota (1–5), estante (abandonado −0,6, relendo +) |
| **Escala do gosto** | Resíduo sobre a linha de base | Classe boa/neutra/ruim em torno da média | −1 a 1 | −0,6 a 1 |
| **Perfil** | Peso por atributo (autoria, elenco, temas, gêneros), encolhimento e IDF | Não há perfil de atributos: lista de obras com peso | Vetor de tags | Afinidade por traço (6 componentes), encolhimento |
| **Geração de candidatos** | Recomendações do TMDB de 40+15 sementes, filmografias de 15 pessoas, 10 temas | Recomendações dos usuários do AniList de toda a base | SteamSpy por 10 tags | Open Library por 16 assuntos, 8 gêneros e 6 autores |
| **Pontuação** | Base + atributos − penalidade (+ cf nas abas Usuários e Geral) | Soma de peso × log2(2 + votos) × nota × favoritos | Afinidade × Wilson × popularidade | Média ponderada de componentes normalizados |
| **Popularidade e qualidade** | Na base (β·q), penalidade abaixo de 6, corte pelo percentil 10 | × (0,75 a 1,25) pela nota média; filtro joia/popular | Wilson + α (nicho/equilibrado/consagrados); mínimo de 200 avaliações | Componente de peso 1 (leitores + nota) |
| **Por usuários parecidos** | Indireto: recomendações do TMDB | Sim: é o motor (recomendações dos usuários) | Não | Não |
| **Diversidade** | MMR (λ 0,7), 2 por diretor e 1 por coleção no top 20, faixas de descoberta | Só uma obra por franquia | Nenhuma | Limite por autor (filtro opcional) |
| **Filtros** | Gênero, década, idioma, nota externa, curtas, watchlist, não lançados | Formato, país, +18, situação, gênero e tag, anos, tamanho, nota, popularidade, dublagem | Mínimo de avaliações, % positivas, quantidade | Autores novos ou conhecidos, ano, páginas, por autor |
| **Já consumido** | id do TMDB + duplicatas juntadas | Franquia inteira começada sai | Possuídos, família e edições inferidas | Obra da OL, Wikidata, título-base e autor, edições e coletâneas |
| **Continuações** | Lista Franquias (coleção do TMDB) | Aba Novidades (relações do AniList) | Não trata | Lista Séries ("seguido por" do Wikidata) |
| **Explicação** | Até 3 atributos, com o favorito ou curtido de origem | "Por causa de" obras da base | 3 tags | 2 componentes |
| **Feedback** | Já vi, Mais assim, Não me interessa | Não | Não | Correção de casamento (não de gosto) |
| **Avaliação offline** | Sim (watchlist no top 50, hold-out de 15%) | Não | Não | Não |
| **Tempo** | 15 s na 1.ª vez, cerca de 1 s com cache (medido) | 45 s a 1,5 min na 1.ª vez (limite do AniList), menos de 1 s com cache (medido) | Segundos para recomendar, depois da fase 2 do perfil (não medido aqui) | Dezenas de segundos, com uns 30 pedidos à OL e um ao Wikidata (não medido aqui) |

---

## 6. Sugestão: o que vai para o motor comum e o que fica em cada mídia

Por enquanto, nada disto foi implementado. É uma proposta para discutir depois das suas críticas.

### 6.1 Motor comum

1. **Escala única de gosto por registro, de −1 a 1.** Cada adaptador converte os seus sinais (nota, curtido, horas, estante) para essa escala. Com isso, os passos seguintes ficam iguais para todos.
2. **Linha de base de qualidade:** regressão da sua nota sobre a qualidade bayesiana pública, e o resíduo como gosto pessoal. Vem dos filmes e serve a todos que têm nota pública (AniList, Steam pelo Wilson, Open Library pela nota). É o que separa "é bom" de "é a sua cara".
3. **Pesos de atributos com encolhimento:** `Σresíduo / (n + k)`, mais o IDF. Grupos e k vêm do adaptador; contribuição e limites são comuns. Assim os animes ganham um modelo de conteúdo (gêneros, tags, estúdio, staff), os jogos trocam o perfil de tags por esse, e os livros já são isso.
4. **Combinação de sinais:** conteúdo + colaborativo, com o colaborativo em z-score e um peso α ajustável, como nas três abas dos filmes. Os animes passam a ter "por conteúdo", "por usuários" e "geral".
5. **Ajuste de popularidade num lugar só:** um botão de nicho a consagrado, que vale para todas as mídias, no lugar do multiplicador de cada uma.
6. **Diversidade:** MMR com a similaridade por grupos do adaptador, travas por criador e por franquia no topo, e faixas de descoberta e fora da bolha.
7. **Franquias e séries:** a união de conjuntos já é comum. O comum separa a franquia começada (vai para "Continuações") da não começada (uma por franquia na lista). A fonte das relações fica no adaptador.
8. **Feedback** (já vi, mais assim, não me interessa) e **explicações** (atributo ou obra de origem) para todas as mídias.
9. **Avaliação offline** (hold-out e watchlist ou planejados no top N) para comparar mudanças com números, em todas as mídias.

### 6.2 Específico de cada mídia (adaptador)

- **Importar e converter sinais.** Cada fonte tem a sua semântica:
  - Letterboxd: nota, curtido, favorito, watchlist;
  - AniList: nota, status, progresso, favoritos de obra, pessoa e estúdio;
  - Steam: horas, mediana e conquistas;
  - Skoob: estante e nota.
- **Casar com a obra canônica.** Título e ano no TMDB; edições da Steam; ISBN, título e autor na Open Library. Cada um tem as suas armadilhas.
- **Geradores de candidatos.** Cada catálogo tem portas diferentes: recomendações do TMDB e filmografias; recomendações dos usuários do AniList; SteamSpy por tag; assuntos da Open Library.
- **Grupos de atributos e os seus k e pesos:**
  - filmes: autoria, elenco, temas, gêneros;
  - animes: estúdio, staff, gêneros, tags;
  - jogos: tags, desenvolvedora;
  - livros: autor, gênero, assunto, ambientação.
- **Fonte das relações de franquia:** coleção do TMDB, relações do AniList, "seguido por" do Wikidata e, nos jogos, o nome-base.
- **Filtros da interface próprios da mídia:** dublagem, episódios ou capítulos, páginas, % de avaliações positivas, idioma.
- **Telas de perfil**, que mostram coisas diferentes em cada mídia.

### 6.3 Perguntas para decidir

1. Os animes devem ganhar um modelo de conteúdo (estúdio, staff, tags) ao lado do colaborativo, ou o colaborativo do AniList basta?
2. Anime e mangá devem ter um perfil só, ou continuar separados?
3. Assistido sem nota (filmes), em andamento ou abandonado (animes) e quero ler (livros) devem pesar? Quanto?
4. A popularidade deve ter um botão único, igual em todas as mídias?
5. Vale manter três abas (conteúdo, usuários, geral) em todas, ou só a geral com o peso ajustável?
