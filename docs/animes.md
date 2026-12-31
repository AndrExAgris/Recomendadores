# Recomendador de animes e mangás

Refeito em 25/12/2026. O código fica em `src/adaptadores/animes/`: `anilist.js` faz as consultas, `index.js` monta a base do gosto e a visão por usuários, `conteudo.js` e `motor.js` fazem a visão por conteúdo (só animes), `tags.js` traduz as tags.

## Por usuários (animes e mangás)

1. Cada obra da base tem um peso: positivo se você gostou, negativo se não gostou. A favor, o peso para em 1 nos animes e 1,5 nos mangás; contra, vale metade.
2. Cada recomendação feita no AniList para essa obra soma `peso × log2(2 + votos) / log2(4 + total de votos da obra)`. Sem a divisão, as obras famosas, que têm milhares de votos, abafavam as outras. Nos animes, a soma é multiplicada por `1 + log2(1 + quantas obras suas apontam para ela)`: várias pessoas chegando à mesma obra por caminhos diferentes vale mais que um voto forte só.
3. Entram a nota pública (0,2 por desvio), criadores favoritos (+15% cada, até 2) e o controle comum de popularidade.
4. Fora: menos de 2.000 pessoas no anime ou 500 no mangá, e as franquias já começadas.
5. Variedade: até 2 obras por estúdio (ou autor) a cada 20 e desconto para obras muito parecidas.

O botão Não mostrar de cada cartão tira a obra e a franquia dela das duas visões. Fica em `dados/ajustes/animes-<usuário>.json` (ou `mangas-`), fora do banco, e se desfaz em Escondidos, dublagem e dados.

## Por conteúdo (só animes)

Candidatos: os 1.500 animes mais vistos do AniList, um catálogo só para todos, guardado por 30 dias. Ele é baixado sozinho quando o servidor sobe (30 consultas, cerca de 1 minuto). Uma obra por franquia, a primeira.

| Sinal | O que é | Peso |
| --- | --- | --- |
| Hábito | Quanto você vê deste tipo (gênero, tags, década, formato, país) comparado com o catálogo | 1,6 |
| Popularidade | Quantas pessoas têm na lista; depois passa pelo controle comum | 0,8 |
| Qualidade | Nota pública, puxada para 6,8 quando pouca gente viu | 0,5 |
| Conteúdo | Estúdio (2), staff (1), gênero (1) e tags (0,25) das franquias de que você gostou; o raro vale mais | 0,2 |

Uma descoberta a cada 10: menos vista que metade dos seus animes, nota 7,4 ou mais e entre as 200 melhores.

## Medida

`make avaliar-animes USUARIO=nome` esconde 20% das franquias, 10 vezes, e vê se elas voltam. NDCG@100 da lista da página; entre parênteses, a chance de uma franquia de que a pessoa gostou ficar acima de uma de que não gostou.

| Visão | Perfil | Antes | Agora |
| --- | --- | --- | --- |
| Animes por usuários | André | 0,426 (0,592) | 0,522 (0,578) |
| Animes por usuários | Kuno | 0,316 (0,556) | 0,413 (0,754) |
| Animes por conteúdo | André | 0,090 (0,417) | 0,369 (0,684) |
| Animes por conteúdo | Kuno | 0,157 (0,686) | 0,522 (0,766) |
| Mangás | André | 0,290 (0,668) | 0,382 (0,710) |
| Mangás | Kuno | 0,111 (0,617) | 0,124 (0,533) |

Em 31/12/2026, o teto a favor menor e a conta de quantas obras apontam para a mesma, com os mesmos dados antes e depois:

| Animes por usuários | Antes | Agora |
| --- | --- | --- |
| André, NDCG@100 | 0,531 | 0,564 |
| Kuno, NDCG@100 | 0,344 | 0,406 |

Nos mangás a mesma mudança não ajudou (0,421 para 0,410 e 0,126 para 0,141, com mais obras ruins no alto), então eles ficaram como estavam. A medida muda um pouco com os dados do AniList de cada dia: compare sempre os dois lados na mesma hora.

Testado e deixado de fora: voto sem logaritmo, fração simples dos votos, nota pública com peso maior (sobe os bons acima dos ruins, mas perde acertos no topo), mais peso para tags e staff.
