# Recomendador de filmes

Refeito em 23/12/2026. O código fica em `src/adaptadores/filmes/` (`index.js` junta tudo, `motor.js` é a conta, `movielens.js` o treino, `ajustes.js` o botão, `notas.js` o IMDb e o Rotten Tomatoes).

## Como recomenda

1. **Gosto.** Só `ratings.csv`, curtidas e os 4 favoritos. Cada filme vale a distância até a sua média; curtida e favorito reforçam; visto sem nota é neutro; a watchlist dá um empurrão pequeno. Resenhas e reassistidas são ignoradas. A identificação no TMDB é exata: título e ano, ou um título alternativo oficial igual.
2. **Candidatos** (uns 2.000): vizinhos do MovieLens, recomendados do TMDB, filmografias e temas de maior peso, bem avaliados e novidades. Franquia entra pelo próximo filme que você não viu.
3. **Sinais**, todos na mesma escala (desvios em relação à média dos candidatos):

| Sinal | O que é | Peso com MovieLens | Peso sem |
| --- | --- | --- | --- |
| Usuários parecidos | Quem gostou do que você gostou também gostou deste (MovieLens) | 0,9 | |
| Recomendados do TMDB | O mesmo papel para os filmes que o MovieLens não conhece | | 0,12 |
| Conteúdo | Diretor, roteirista, elenco, gênero, tema, país, idioma, época e produtora, com média corrigida `(3 × média + soma) / (n + 3)`; o raro vale mais e o total é dividido pelo tamanho da ficha, para coincidências fracas não somarem | 0,3 | 0,42 |
| Hábito | Gêneros, épocas, países e idiomas que você vê muito ou pouco | 0,2 | 0,5 |
| Qualidade | Nota pública com correção por poucos votos | 0,2 | 0,72 |

4. **Popularidade**: o controle comum do projeto, no Equilibrado.
5. **Lista** com variedade (MMR), até 2 filmes por diretor ou roteirista a cada 20 e um por franquia. Garantida, Normal e Arriscada põem 1, 3 ou 5 descobertas a cada 10. Descoberta é um filme pouco conhecido ou fora do seu costume, com motivo forte.
6. **Botão Ajustar**: mais e menos mudam a nota; nenhuma bloqueia. O "mais" leva no máximo 3 filmes de fora do topo a cada 10. Fica em `dados/ajustes/filmes-<usuário>.json`.

## MovieLens

`make movielens` (ou o botão nos ajustes) baixa o ml-32m da fonte oficial, confere o md5, treina e apaga os dados brutos. O modelo é uma regressão linear entre filmes (EASE), só com filmes de 500 avaliações ou mais e relações com pelo menos 50 pessoas em comum. O resultado tem 6.223 filmes e uns 2 MB. O servidor só lê `dados/movielens/relacoes.json.gz`; para levar a outro servidor, copie o arquivo.

O arquivo **não vai no repositório**: a licença do MovieLens deixa redistribuir dados derivados só sob as mesmas condições (sem uso comercial, por exemplo), e a GPL deste repositório não impõe essas condições.

## Medidas

Perfil do André: 406 filmes identificados com nota, 20% escondidos em cada uma de 5 rodadas, ajustes e watchlist desligados. "Bom" é curtido, favorito ou acima da média. `make avaliar-filmes USUARIO=nome` repete a medida do motor novo.

| | Bons nos 20 primeiros | Recall@50 | Recall@100 | NDCG@100 | Bons acima dos ruins |
| --- | --- | --- | --- | --- | --- |
| Mais populares | 26% | 0,25 | 0,33 | 0,31 | 0,62 |
| Motor antigo | 8% | 0,08 | 0,10 | 0,11 | 0,78 |
| **Motor novo** | **51%** | **0,34** | **0,45** | **0,49** | **0,77** |
| Lista do modo Garantida* | 44% | 0,34 | 0,43 | 0,46 | |
| Lista do modo Normal* | 40% | 0,27 | 0,41 | 0,43 | |
| Lista do modo Arriscada* | 33% | 0,23 | 0,37 | 0,37 | |

\* Medidas com a versão final das listas e outro sorteio das rodadas (o do `make avaliar-filmes`), em que o motor sozinho faz 49%, 0,36, 0,44, 0,48 e 0,76.

Nos "bons acima dos ruins" o novo empata com o antigo: a diferença cabe na variação entre as rodadas.

Em 257 usuários do MovieLens fora do treino (medida feita com uma bancada à parte, que não ficou no repositório):

| | Recall@20 | NDCG@100 | Bons acima dos ruins |
| --- | --- | --- | --- |
| Motor antigo | 0,13 | 0,17 | 0,713 |
| **Motor novo** | **0,35** | **0,46** | **0,718** |

Watchlist (51 filmes, sem usá-la como sinal): nos 200 primeiros o novo traz 18, os populares 10 e o antigo 5; nos 50 primeiros, 3, 4 e 3.

### Sinais testados e tirados

- **Semântico** (gêneros e temas em vetores): nenhuma melhora significativa, nas notas do André (NDCG 0,475 com ele, 0,489 sem) nem nos 257 usuários.
- **Preferência aprendida em pares**: idem (NDCG 0,479).
- 300 vizinhos por filme em vez de 100: sem ganho, e o arquivo fica mais que o dobro.

### Tempo

Primeira importação: uns 60 s, quase tudo esperando o TMDB. Depois de aberto o servidor, a primeira lista leva 1 a 2 s; trocar o modo ou ajustar, 0,2 s.
