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
| Animes por usuários | 0,426 (0,592) | a medir, Kuno |
| Animes por conteúdo | 0,090 (0,417) | a medir |
| Mangás | a medir | a medir |

## Ciclos

| # | Área | O que mudou | Próxima |
| --- | --- | --- | --- |
| 1 | Filmes, recomendação | 25 variantes de peso e 5 de montagem da lista testadas nos dois perfis: nenhuma ganha, ficaram as atuais. Piso de qualidade das descobertas sobe (sai o obscuro). Nova medida `make avaliar-animes`; as medidas usam o código da pasta, não o da imagem | Animes por conteúdo |
