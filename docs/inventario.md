# Recomendadores: inventário dos recomendadores atuais (fase 1)

Levantado em 15/12/2026, no repositório `AndrExAgris/Projetos` (pasta `~/code/Projetos`), commit `0340915`. Nada foi mudado lá: os quatro continuam funcionando até o novo empatar com eles em cada mídia.

## Visão geral

| | Filmes | Mangás e animes | Livros | Jogos |
| --- | --- | --- | --- | --- |
| Pasta | `projetos-html/paginas/recomendador-filmes` | `projetos-html/paginas/recomendador-mangas-animes` | `recomendador-livros` | `recomendador-steam` |
| Tipo | página estática (nginx compartilhado, porta 8100) | página estática (nginx compartilhado, porta 8100) | servidor Python + página (porta 8130) | servidor Python + página (porta 8140) |
| Onde roda o motor | navegador (`motor.js`) | navegador (script no `index.html`) | servidor (`obras.py`) | navegador (`web/app.js`); o servidor só busca e guarda dados |
| Linguagem | JavaScript | JavaScript | Python 3.9+ (só biblioteca padrão) e JS na página | Python 3.8+ (só biblioteca padrão) e JS na página |
| Dependências | JSZip 3.10.1 por CDN (só para ler o .zip) | nenhuma | nenhuma | nenhuma |
| Fonte do histórico | exportação do Letterboxd (.zip ou .csv) enviada pela pessoa | perfil público do AniList (nome de usuário) | estante do Skoob (login com email e senha, não guardados) | perfil público da Steam (SteamID ou URL) |
| Fontes de dados públicos | TMDB (chave); Wikidata (Rotten Tomatoes, Metacritic, id do IMDb) e agregarr (nota do IMDb) | AniList GraphQL; Dublapédia (wiki do Fandom) para dublagem | Open Library, Wikidata (API e SPARQL), páginas públicas do Skoob | API da Steam (chave), loja da Steam, SteamSpy, Wikidata |
| Segredos | `segredos.js` com `TMDB_KEY` | nenhum | `OPEN_LIBRARY_CONTATO` (email, opcional) | `STEAM_API_KEY` |
| Onde guarda dados | sessionStorage (perfil da sessão), localStorage (ajustes e feedback), IndexedDB `proxima-sessao` (cache do TMDB) | localStorage (relações das franquias por 14 dias, banco de dublagem, filtros, bônus de favorito) | SQLite `dados/cache.sqlite` (cache), JSON em `dados/` (estante, correções), localStorage (pesos) | arquivos JSON em `dados/cache` (7 dias), `dados/chave_steam.txt`, localStorage (configuração) |
| Linhas (sem brancas) | cerca de 1.330 de JS | cerca de 1.170 de JS | 1.310 de Python e 540 de JS | 750 de Python e 790 de JS |
| Open Design | 2.0 (cópia em `projetos-html/paginas/open-design`) | idem | 2.0 (cópia em `web/open-design`) | idem |

O `Projetos` está com o Open Design 2.0.3 (o atual é 2.1.0). Não atualizei porque a regra é não mexer nos recomendadores antigos; o Recomendadores começa já na 2.1.0.

Somando os quatro: cerca de 3.700 linhas de JavaScript e 2.060 de Python. Três dos quatro motores de recomendação são em JavaScript; só o de livros é em Python.

---

## 1. Filmes (Letterboxd + TMDB)

### Telas

- **Perfil (início):** importa o .zip da exportação do Letterboxd (watched, ratings, diary, watchlist, likes, profile). Depois mostra o perfil: filmes importados, distribuição das notas, gêneros, décadas, diretores e atores mais vistos e mais bem avaliados, maiores notas.
- **Por usuários:** recomendações pelo sinal colaborativo (filmes recomendados pelo TMDB a partir de 2 ou mais dos seus filmes).
- **Geral:** previsão de nota mais o sinal colaborativo.
- **Por conteúdo:** só previsão de nota pelos atributos.
- Em cada lista: filtros (busca por título, ordenar por compatibilidade, nota média ou ano, nota média mínima, de/até, idioma original e opções), sorteio entre as melhores, painel "Continue a franquia" (filmes de coleções que você já começou), cartão de detalhes com o porquê.
- **Ajustes do recomendador:** pesos (usuários semelhantes, qualidade pública, curtidas e favoritos), variedade (diversidade, descoberta, obscuridade, curtas, watchlist), feedback salvo e avaliação offline.
- Feedback por filme: "Já vi" (com nota), "Mais assim" e "Não me interessa".

### Regras de recomendação (`motor.js`)

- **Previsão de nota, não semelhança.** Histórico de 0 a 10; curtida +1,0 e favorito +1,5 (multiplicados pelo ajuste); curtido sem nota vale a sua média mais o bônus. Duplicatas e coletâneas do mesmo diretor são juntadas (sem juntar continuações).
- **Linha de base:** regressão da sua nota sobre a qualidade pública (média bayesiana do TMDB, C = 6,5 e m = 300 votos), com encolhimento do β para 0,5 com menos de 30 notas.
- **Pesos dos atributos pelo resíduo** (o quanto você gostou além do que a qualidade previa), com encolhimento por grupo: autoria (direção, roteiro, produção, música, fotografia; k = 3), elenco (k = 4), temas/keywords (k = 5, com IDF no próprio histórico), gêneros (k = 15), coleção. "Não me interessa" soma −0,5 nos atributos.
- **Contribuição:** maior peso do grupo + 0,25 × o resto, limitada a ±1,5 por grupo e ±2,5 no total; penalidade para qualidade abaixo de 6.
- **Candidatos com custo fixo:** recomendações do TMDB de até 40 sementes positivas e 15 negativas, filmografias das 15 pessoas de maior peso, filmes mais votados dos 10 temas de maior peso; no máximo 400 com detalhes.
- **Filtro de obscuridade** calibrado pelo seu histórico (percentil dos votos dos seus filmes).
- **Diversificação:** MMR (λ = 0,7) com similaridade por autoria, elenco, temas e gêneros; no topo 20, até 2 por diretor e 1 por coleção.
- **Faixas de descoberta:** parte do top 20 vem de "descoberta" (sinal colaborativo forte, pouca semelhança, qualidade ≥ 7) e de "fora da bolha" (gêneros e temas pouco vistos, qualidade ≥ 7,5), intercaladas uma a cada três.
- **Franquias:** filmes de coleções que você já viu saem das listas e vão para "Continue a franquia", com previsão pela média dos resíduos da coleção.
- **Explicação:** até 3 motivos ("Assinatura: diretor X, porque você curtiu Y").
- **Notas de outros sites:** TMDB, IMDb (via agregarr, pelo id do IMDb do Wikidata), Rotten Tomatoes e Metacritic (Wikidata), com a média delas no cartão e no filtro "nota média mínima". Buscadas só para os 120 primeiros e para o que aparece na tela.
- **Avaliação offline:** quantos da watchlist aparecem no top 50 e hold-out de 15% dos filmes bons.

---

## 2. Mangás e animes (AniList)

### Telas

- **Início:** campo com o nome de usuário (ou URL) do AniList.
- **Perfil:** dados do usuário, listas por status, favoritos (obras, staff e estúdios) e atalhos para as três abas.
- **Mangás** e **Animes:** recomendações com painel de "Base da recomendação" (média usada, quantas franquias boas, neutras e ruins) e filtros: formatos, gêneros e temas (incluir ou excluir), país, ano, tamanho, nota média mínima, popularidade (joias, populares), em lançamento ou completo, adulto, dublagem (animes), mostrar planejados, completos ou abandonados, ordenar por compatibilidade, nota, popularidade ou data; "Surpreenda-me".
- **Novidades:** continuações lançadas ou anunciadas das obras que você completou e ainda não estão na sua lista, com filtros.
- **Dublagem e dados:** banco de dublagem da Dublapédia (atualizar, exportar, importar), bônus de favorito, dados guardados.

### Regras de recomendação (mudanças recentes, commit `aa57dd2`, 14/12/2026)

Estas são as que precisam ir para o motor comum:

- **Franquia:** obras ligadas por continuação, prequel, obra principal e história paralela (relações do AniList, guardadas por 14 dias) formam uma franquia, por união de conjuntos.
- **Nota consolidada por franquia:** a nota de cada obra é a média das suas notas na franquia inteira (temporadas, filmes, especiais).
- **Faixas em torno da sua média:** média das suas notas (fixa em 6,5 com menos de 30 notas). Boa = média + 1 ou mais; ruim = média − 1 ou menos; neutra no meio.
- **Pesos positivos e negativos:** boa = 2 + 0,75 × (nota − média − 1); neutra = 1; ruim = −(1 + 0,5 × (média − 1 − nota)), ou seja, tira pontos do que ela recomenda. Favorito soma 1,5 à nota (ajustável). Cada franquia conta uma vez: o peso é dividido entre as obras dela.
- **Base:** toda obra com nota, as em andamento, os favoritos e, se ligado, as completas sem nota.
- **Candidatos:** recomendações dos usuários do AniList para cada obra da base (15 por obra), somadas com peso × log2(2 + votos da recomendação).
- **Sem continuações na lista:** cada franquia aparece uma vez, pela primeira obra que você não viu (a mais antiga; série antes de OVA, especial ou filme lançado até 18 meses antes dela). Franquia de que você já viu alguma obra fica de fora (vai para Novidades).
- **Pontuação final:** soma × fator de qualidade (0,75 + 0,5 × nota média/100) × bônus de staff e estúdios favoritos (+15% por nome, até +30%).

---

## 3. Livros (Skoob + Open Library + Wikidata)

### Telas

- **Perfil:** importar a estante do Skoob (email e senha) e acompanhar o progresso; depois, métricas (lidos, páginas, nota média, lendo, quero ler, abandonados), autores mais lidos, gêneros e assuntos favoritos, evitados, "o que você está lendo" e "próximo da série".
- **Recomendações:** lista com a "Base da recomendação" (peso de gênero, assuntos, autor, lugar e época da história, época de publicação, tamanho e popularidade, salvos no navegador) e "livros por autor" (3 por padrão).
- **Estante e dados:** a estante salva, a aba Conferência (corrigir a obra casada, escolhendo entre opções da Open Library ou colando um endereço da Open Library ou um item do Wikidata), reprocessar, apagar a estante, limpar o cache.
- API local: `/api/estante`, `/api/importar`, `/api/reprocessar`, `/api/recomendacoes`, `/api/corrigir`, `/api/opcoes`, `/api/tarefa/<id>` (progresso das tarefas em segundo plano), `/api/diagnostico`, `/api/apagar-estante`, `/api/limpar-cache`.

### Casamento de obras

Edição do Skoob → obra da Open Library (`/works/OL...W`) por ISBN, título original e título em português com o autor, e por último Wikidata. Títulos comparados sem acento, artigo e palavras de edição; autores com grafias diferentes. Correções manuais valem antes de tudo.

### Regras de recomendação (`obras.py`)

- **Peso de cada livro:** com nota, (nota − 2,8)/2,2, no máximo 1 (+0,2 se relendo); sem nota: lido 0,3, relendo 0,8, lendo 0,35; quero ler 0,1; abandonado −0,6.
- **Afinidade por traço**, com encolhimento (k = 2 para autor, gênero, assuntos e ambientação; k = 3 para época e tamanho): soma dos pesos / (n + k).
- **Candidatos:** buscas na Open Library pelos 16 assuntos e 8 gêneros de maior afinidade (ordenadas por "readinglog") e pelos 6 autores de maior afinidade; prévia barata e no máximo 500 com dados do Wikidata.
- **Fora da lista:** tudo da estante em qualquer edição (pela obra, pelo item do Wikidata e pelo título com o autor), edições especiais, boxes e coletâneas de autor já lido.
- **Pontuação por componente** (autor, gênero, assuntos, ambientação, época, tamanho, popularidade), cada um normalizado para 0 a 1, com metade do pior traço negativo; o peso de cada componente é escolhido na página.
- **Séries:** próximo livro da série pelo "seguido por" do Wikidata.

---

## 4. Jogos (Steam)

### Telas

- **Perfil:** SteamID ou URL; biblioteca com horas, conquistas, nota de gosto (Adorou, Gostou, Neutro, Não curtiu) e o motivo; jogos do Steam Family (marcados à mão ou inferidos pelas conquistas).
- **Recomendações:** jogos que você não tem, com filtros de popularidade (nicho, equilibrado, consagrados), aba da lista de desejos.
- **Configurações:** chave da API (colada na página ou no `.env`).
- O servidor avisa quando a versão da página e a do servidor não batem (`VERSAO` nos dois).

### Regras de recomendação (`web/app.js`)

- **Gosto de −1 a 1 por jogo**, três sinais: horas (50%; 1 h neutro, 200 h máximo, menos de 10 min num jogo longo é negativo), tempo comparado com a mediana do SteamSpy (30%) e conquistas (20%, sem as que 60% ou mais dos jogadores têm; menos de 10% de 5 ou mais relevantes conta contra). Sinal que falta divide o peso. Jogos idle: tempo pesa menos. Steam Family sem tempo: só as conquistas.
- **Perfil de tags:** soma das 20 tags de cada jogo (raiz da proporção de votos), pesadas pelo gosto e pelo tempo; desgosto pesa metade; tags genéricas pesam 0,3.
- **Candidatos:** jogos das tags (SteamSpy e catálogo do Wikidata), sem os que você tem.
- **Pontuação:** afinidade de tags × (0,35 + 0,65 × limite inferior de Wilson das avaliações) × ajuste de popularidade.
- **Explicação:** as 3 tags não genéricas que mais pesaram.

---

## O que é comum aos quatro (candidato ao motor comum)

| Conceito | Filmes | Animes | Livros | Jogos |
| --- | --- | --- | --- | --- |
| Sinal de gosto por obra | nota 0–10 + curtida/favorito | nota 0–10 (100 no AniList) + favorito, consolidada por franquia | nota 1–5 + estante | horas + mediana + conquistas |
| Normalização | resíduo sobre a linha de base | faixas em torno da média do usuário | (nota − 2,8)/2,2 | já sai de −1 a 1 |
| Sinal negativo | rc < 0 vira semente negativa; "Não me interessa" | obra ruim tira pontos | abandonado −0,6 | desgosto pesa metade |
| Atributos | pessoas, temas, gêneros, coleção | gêneros, tags, staff, estúdios | autor, gênero, assuntos, ambientação, época, tamanho | tags |
| Encolhimento | por grupo (k) | divisão do peso por franquia | por componente (k) | normalização pelo máximo |
| Candidatos | recs do TMDB + filmografias + temas | recs dos usuários do AniList | buscas por assunto, gênero, autor | listas de tags |
| Agrupamento de série/franquia | coleção do TMDB | relações do AniList | séries do Wikidata | (não há) |
| Qualidade pública | média bayesiana | nota média | nota e leitores da Open Library | Wilson das avaliações |
| Diversidade | MMR + travas | uma obra por franquia | livros por autor | (não há) |
| Explicação | 3 motivos | obras de origem | motivo por componente | 3 tags |
