# Progresso: 15 ciclos de crítica e melhoria

Início: 25/12/2026 18:21 UTC. Volta ao estado anterior: tag `pre-melhorias`.
O `.env.example` já estava com uma mudança não commitada (espaços no fim de duas linhas): não é desta sessão, fica de fora dos commits.

## Qualidade de partida (NDCG@100; "bons > ruins" entre parênteses)

| Recomendador | André | Segundo perfil |
| --- | --- | --- |
| Filmes, motor | 0,491 (0,758) | 0,633 (0,743), cinefilo_teste |
| Filmes, lista Normal | 0,419 | 0,620 |
| Jogos, motor | 0,186 | 0,316, MAX |
| Jogos, lista Normal | 0,172 | 0,295 |
| Animes por usuários | 0,426 (0,592) | 0,316 (0,556), Kuno |
| Animes por conteúdo | 0,090 (0,417) | a medir |
| Mangás | 0,290 (0,668) | 0,111 (0,617) |

## Ciclos

| # | Área | O que mudou | Próxima |
| --- | --- | --- | --- |
| 1 | Filmes, recomendação | 25 variantes de peso e 5 de montagem da lista testadas nos dois perfis: nenhuma ganha, ficaram as atuais. Piso de qualidade das descobertas sobe (sai o obscuro). Nova medida `make avaliar-animes`; as medidas usam o código da pasta, não o da imagem | Animes por conteúdo |
| 2 | Jogos, recomendação | Jogos fora da base de bibliotecas (de 2018 em diante) ganham meio desvio: o topo deixa de ser quase só de antes de 2018. "Prologue" e "benchmark" não são recomendados. Testados e deixados de fora: limite menor nos vizinhos, mais peso de conteúdo, outros pesos | Animes e mangás por usuários |
| 3 | Animes e mangás por usuários | O voto vale em relação ao total da obra de origem, teto no peso a favor e metade contra, variedade de estúdio e autor, "combina" de 0 a 100 no cartão. André 0,426 → 0,522, Kuno 0,316 → 0,413, mangás 0,290 → 0,382 | Animes por conteúdo |
| 4 | Animes por conteúdo | Motor novo (hábito, qualidade, popularidade e conteúdo na mesma escala) sobre um catálogo único de 1.500 animes. André 0,090 → 0,369; bons acima dos ruins de 0,417 para 0,684. Motivos em português com exemplo do que a pessoa viu | Página inicial |
| 5 | Página inicial e navegação | Quem já importou vê cartões curtos com "Ver recomendações": um clique em vez de dois, as quatro mídias quase numa tela só de celular. Jogos mostram o nome da Steam, não o número | Importação |
| 6 | Importação | Erros dizem o que fazer (arquivo errado, lista do IMDb, exportação vazia, que antes criava um perfil vazio); aceita os .csv soltos do Safari; resumo ao terminar; os títulos de fora explicam que são séries e episódios. Conferido: 6 títulos difíceis casados certo, série e título inventado ficam de fora | Ajustes por item |
| 7 | Ajustes por item | Dentro do Ajustar, "Já vi este filme" e "Já joguei em outro lugar" tiram só o item, em um toque. Animes e mangás ganham "Não mostrar", com lista para desfazer: antes não havia como tirar uma sugestão | Filtros, modos e celular |
| 8 | Filtros, modos e celular | Filtros ligados aparecem em fichas acima da lista, cada uma sai com um toque, e o botão Filtros mostra quantos são; tirar um filtro nos animes não refaz mais a conta. No celular todas as abas cabem na tela e a lista começa mais perto do topo | Perfis de animes e mangás |
| 9 | Perfis de animes e mangás | Números conferidos com uma conta à parte: todos certos. "Suas maiores notas" mostra uma obra por franquia, capas nítidas (eram de 100 px), décadas por extenso, gráfico repetido some quando é igual ao de cima | Perfis de filmes e jogos |
| 10 | Perfis de filmes e jogos | Números conferidos com uma conta à parte. "Filmes vistos" contava 81 séries e episódios (505 em vez de 424): agora separa. Anos por extenso, seis métricas em duas fileiras, capa dos jogos fora da conta | Container e comandos |
| 11 | Container e comandos | `make up` espera o servidor responder e mostra o endereço (ou o motivo de não subir); `make status` diz se o servidor responde; checagem de saúde na imagem; o servidor fecha o banco e para em 0,3 s; logs limitados a 15 MB | Desempenho |
| 12 | Desempenho | Respostas e páginas comprimidas: a lista de animes cai de 2,1 MB para 0,36 MB, a de jogos de 1,3 MB para 0,23 MB; arquivos com ETag; as páginas perguntam pelo resultado mais cedo. Filmes com 1.800 vistos: 1,35 s contra 1,0 s com 425 (35 s só na primeira vez, baixando do TMDB) | Filmes de novo |
| 13 | Filmes de novo | Mais 11 variantes do motor medidas (gosto recente, força dos vizinhos, sinal do TMDB): nenhuma melhora os dois perfis, então o motor ficou igual. Continuações começam pelas franquias de que você mais gostou, com a sua média, ou por data | Animes e mangás de novo |
| 14 | Animes e mangás de novo | Novidades: obra antiga e parada só é consultada de novo a cada 5 a 9 dias (era todo dia, 20 a 35 s de espera); data do próximo episódio por extenso. Listas dos dois perfis relidas | Revisão geral e documentação |
| 15 | Revisão geral | Continuações de jogos na mesma ordem (a série a que você mais se dedicou, 4 por vez) e sem DLC; todas as páginas revistas em 1280 e 390 px; medidas refeitas; nenhuma chave nas respostas; CLAUDE.md, README e docs em dia | Fim |
