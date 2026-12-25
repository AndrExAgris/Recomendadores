# Recomendador de jogos

Refeito em 23/12/2026. O código fica em `src/adaptadores/jogos/`: `steam.js` busca os dados, `interesse.js` mede a dedicação a cada jogo, `bibliotecas.js` treina as relações, `motor.js` é a conta, `index.js` junta tudo e `dimensoes.json` é a tabela de tags.

## Como recomenda

1. **Interesse em cada jogo**, de 0 (neutro) a 1. Horas não são nota:
   - **Tempo**: o percentil da pessoa entre os jogadores do mesmo jogo, estimado pela média e mediana do SteamSpy (distribuição lognormal). Até o percentil 25 é neutro.
   - **Conquistas**: raridade das 3 mais raras já feitas e quantidade. Com horas, só somam (até 35%); sem horas, são o sinal principal.
   - **Idle**: o tempo vale 30%.
   - **Nunca aberto ou largado cedo**: neutro, não conta nem a favor nem contra.
   - **Atual**: últimas 2 semanas, última partida e última conquista; cai pela metade a cada 45 dias.
2. **Perfil** em 7 dimensões: gameplay, estrutura, progressão, experiência, social, tema e visual. Para mudar uma tag de dimensão ou o peso de uma dimensão, edite `dimensoes.json` e reinicie. Edições do mesmo jogo contam uma vez.
3. **Candidatos**: os 12 mil jogos mais populares da loja, os que as relações apontam e a lista de desejos. Ficam fora os que a pessoa tem (em qualquer edição), os que não estão à venda e os só para adultos.
4. **Sinais**, na mesma escala (desvios da média dos candidatos):

| Sinal | O que é | Peso no arquivo de relações | Peso fora dele |
| --- | --- | --- | --- |
| Jogadores parecidos | Quem jogou os seus jogos também jogou este (bibliotecas públicas) | 0,9 | |
| Conteúdo | Tags por dimensão, estúdio, distribuidora e franquia; o raro vale mais | 0,2 | 0,6 |
| Qualidade | Avaliações positivas, corrigidas quando são poucas | 0,2 | 0,3 |
| Popularidade | Número de avaliações; depois passa pelo controle comum de popularidade | | 0,3 |

5. **Listas**: a principal usa o interesse histórico; "Baseado no que você joga agora" usa o atual. Variedade (MMR), até 2 jogos por estúdio a cada 20 e um por franquia. Garantida, Normal e Arriscada põem 1, 3 ou 5 descobertas a cada 10.
6. **Botão Ajustar**: igual ao dos filmes, em `dados/ajustes/jogos-<steamid>.json`.

## Dados

| Fonte | O que vem | Cache |
| --- | --- | --- |
| API da Steam | Biblioteca, tempo total e das 2 últimas semanas, última partida, conquistas com data e raridade | 30 min a 30 dias |
| Loja da Steam | Tags, categorias, estúdio, distribuidora, franquia, descrição, idiomas, lançamento, preço, avaliações | 7 a 30 dias |
| SteamSpy | Tempo médio e mediano (1 pedido por segundo) | 30 dias |
| Wikidata | Séries e continuações | 7 dias |

- A API **não dá** data de aquisição nem número de sessões. A última partida só vem para o dono da chave.
- Do SteamSpy só se usam os tempos: popularidade e tags vêm da loja, mais completas e atuais.
- Sem IGDB: temas, câmera, estrutura e história vêm das tags; modos de jogo, das categorias; franquia, da loja e do Wikidata; jogos semelhantes, das bibliotecas públicas. O PCGamingWiki bloqueia acesso automático e o Wikidata tem tema em 361 de 133 mil jogos.

## Família Steam

A lista da família só sai com a sessão logada. Com a chave dá para perguntar as conquistas de 100 jogos por vez, então a busca passa por uns 13 mil jogos (30 a 70 s) e fica com os que têm conquista feita e não estão na conta.

- Também aparecem jogos devolvidos e de fim de semana grátis: o botão "Não joguei" tira.
- Jogo sem nenhuma conquista feita, ou fora dos 13 mil, não aparece: dá para incluir à mão.

## Relações entre jogos

`make bibliotecas` (ou o botão em Ajustes) baixa 74 MB do Steam Video Game and Bundle Data (Kang e McAuley, UCSD), treina e apaga os dados brutos. O modelo é o mesmo dos filmes (EASE, `src/util/ease.js`), com 64 mil bibliotecas e "jogou 1 hora ou mais". São 2.184 jogos, quase todos lançados até 2017; os mais novos dependem dos outros sinais e levam um empurrão de meio desvio (25/12/2026): sem ele, só 8% dos 20 primeiros do André eram de 2018 em diante; com ele, 15%, com a mesma medida (NDCG@100 0,186 e 0,184; no outro perfil, 0,316 e 0,321) e mais acerto nos novos (recall@100 0,21 e 0,23; 0,28 e 0,31). O arquivo fica em `dados/bibliotecas/` e não vai no repositório.

## Medidas

Esconde 20% da biblioteca e confere onde os jogos bons escondidos aparecem. O antigo foi portado sem mudar a conta e recebeu os mesmos candidatos do novo.

**299 bibliotecas públicas que não entraram no treino nem na escolha dos pesos** ("bom" = jogou mais que metade dos jogadores; só jogos lançados até 2017):

| | Bons nos 20 primeiros | Recall@50 | Recall@100 | NDCG@100 |
| --- | --- | --- | --- | --- |
| Mais populares | 4% | 0,19 | 0,27 | 0,14 |
| Antigo | 3% | 0,18 | 0,27 | 0,12 |
| **Novo** | **13%** | **0,53** | **0,62** | **0,41** |
| Novo, sem as relações entre jogos | 6% | 0,28 | 0,38 | 0,23 |

**Dois perfis reais** (15 rodadas cada; "bom" = interesse de 0,35 ou mais). Estes dois ajudaram a escolher os pesos dos jogos fora do arquivo, então o número é um pouco otimista:

| | André, Recall@100 | André, NDCG@100 | Outro perfil, Recall@100 | Outro perfil, NDCG@100 |
| --- | --- | --- | --- | --- |
| Mais populares | 0,08 | 0,06 | 0,26 | 0,15 |
| Antigo | 0,03 | 0,02 | 0,24 | 0,11 |
| **Novo** | **0,30** | **0,19** | **0,38** | **0,32** |
| Lista Garantida | 0,29 | 0,18 | 0,32 | 0,29 |
| Lista Normal | 0,27 | 0,17 | 0,34 | 0,30 |
| Lista Arriscada | 0,25 | 0,17 | 0,33 | 0,28 |

`make avaliar-jogos PERFIL=nome` repete a medida do novo.

### Sinais testados e tirados

Em 150 bibliotecas (outras que não as 299), em NDCG@100:

- **Embeddings das tags** (48 dimensões): 0,460 com eles, 0,459 sem.
- **Preferência aprendida em pares**: 0,459 com ela, 0,459 sem.
- **Semelhança jogo a jogo**: 0,460 com ela, 0,459 sem.
- **"Parecidos" da página da loja**: pioravam o perfil do André (0,11 com eles, 0,19 sem) e não ajudavam o outro.
- **Hábito** (o que se joga mais que o normal): sem ganho na nota; ficou só para marcar descobertas.
