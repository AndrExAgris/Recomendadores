# Recomendadores: plano de unificação

15/12/2026 · André

## Decisão: um projeto só, no servidor

Os quatro recomendadores viram um único projeto, o repositório Recomendadores, rodando num container Docker no servidor de casa. Nada vai para o GitHub Pages por enquanto.

Dividir em duas partes (as páginas sem backend no Pages e o resto no servidor) não compensa agora:

- O motor teria que ser empacotado para dois lugares, com dois deploys e o risco de as versões se separarem.
- O ganho do Pages é ser público, e o projeto não vai ser público por enquanto.
- Filmes e mangás também ganham com o servidor: cache dos catálogos, chave do TMDB fora do código e banco compartilhado.

Se um dia ele precisar ficar acessível de fora, o caminho mais curto é expor o mesmo container (proxy reverso com login, túnel ou VPN), não reescrever partes para o Pages.

## Arquitetura

Tudo roda num container só: as páginas chamam o backend, o motor comum faz a recomendação e cada mídia entra por um adaptador.

*(O documento original tem aqui um diagrama, que não veio no texto colado.)*

O navegador fala só com o backend. Os adaptadores buscam os dados externos e guardam o cache no banco.

## Modelo de dados comum

Toda mídia é convertida para os mesmos três objetos. O motor só enxerga esses objetos, nunca o formato original do AniList, do Letterboxd, do Skoob ou da Steam.

| Objeto | Campos | Observação |
| --- | --- | --- |
| Obra | id interno, mídia, ids externos, título original, título em português, ano, criadores com papel, gêneros, tags, popularidade, série ou franquia e posição nela | Uma obra canônica por título: edições e traduções apontam para ela |
| Registro | obra, nota normalizada de 0 a 1, favorito, curtido, status (completo, em andamento, abandonado), data | Vem da importação de cada mídia |
| Perfil | peso de cada gênero, tag e criador, calculado dos registros | Gerado pelo motor, igual para todas as mídias |

Criadores com papel cobrem todas as mídias: diretor e roteirista nos filmes, autor nos livros, estúdio e autor nos mangás e animes, desenvolvedora e publicadora nos jogos.

O quanto você gostou de cada obra é um valor interno do motor e não aparece na tela.

## Contrato do adaptador

Cada mídia é um adaptador com as mesmas funções. Adicionar uma mídia nova (séries, música) é escrever um adaptador novo, sem mexer no motor.

| Função | O que faz | Obrigatória |
| --- | --- | --- |
| importar | Lê o histórico do usuário e devolve registros | Sim |
| resolver | Liga cada registro a uma obra canônica do catálogo, com casamento exato | Sim |
| metadados | Busca gêneros, tags, criadores e popularidade de uma obra, com cache | Sim |
| candidatos | Devolve obras que o usuário ainda não tem, a partir do perfil | Sim |
| gosto | Converte o registro em nota de 0 a 1 (nota, favorito, curtido, horas) | Sim |
| continuações | Lista sequências e próximos volumes de séries já começadas | Não |
| por usuários | Recomendação baseada em usuários parecidos | Não |
| pesos padrão | Pesos iniciais de gênero, tag, criador e popularidade daquela mídia | Sim |

O adaptador também declara os filtros extras da mídia, como dublagem em português nos animes.

## Motor comum

O motor resolve uma vez os problemas que hoje aparecem separados em cada recomendador. A bolha de diretor nos filmes e o Tolkien dominando os livros são o mesmo defeito, e passam a ter uma correção só.

1. Monta o perfil a partir dos registros, com favoritos e curtidos pesando mais que a nota sozinha.
2. Pontua os candidatos por conteúdo: gêneros, tags e criadores, pesados pelo perfil.
3. Aplica diversidade: limite de obras por criador e por franquia, e penalidade para muitas obras parecidas seguidas.
4. Exclui o que o usuário já tem, incluindo outras edições e traduções da mesma obra.
5. Ajusta pela popularidade, com peso configurável por mídia.
6. Aplica os filtros comuns (ano, gênero, obra concluída, nota mínima) e os filtros extras do adaptador.
7. Explica cada recomendação: quais gêneros, tags e criadores mais pesaram, como na tabela de base atual.

Regras de desempenho: no máximo cerca de 1 minuto por execução, e o tempo não pode crescer muito com o tamanho do histórico. Metadados ficam em cache no banco para não serem buscados de novo.

## O que é específico de cada mídia

Só a entrada de dados, o catálogo e alguns extras mudam entre as mídias. O resto é o motor.

| Mídia | Importação | Catálogo | Chave ou login | Extras |
| --- | --- | --- | --- | --- |
| Filmes | Zip exportado do Letterboxd | TMDB | Chave do TMDB no servidor | Recomendação por usuários, notas de vários sites com média |
| Mangás e animes | Listas públicas do AniList | AniList | Nenhuma | Continuações, dublagem da Dublapédia, favoritos do AniList |
| Livros | Estante do Skoob | Open Library e Wikidata | Login do Skoob na importação | Próximos volumes de séries |
| Jogos | Perfil público da Steam | API e loja da Steam | Chave da Steam no servidor | Página de perfil com horas e conquistas |

Os problemas pendentes dos livros (títulos em português, audiolivros sem ISBN, outras edições recomendadas) entram na função resolver do adaptador de livros, usando a obra canônica do modelo comum.

## Segredos e senhas

Chaves de API ficam só no servidor, nunca no código nem na página.

- A chave do TMDB e a chave da Steam ficam num arquivo `.env` fora do Git, lido pelo container. O repositório tem só um `.env.example` com os nomes das variáveis.
- O login do Skoob é digitado na hora da importação e usado só naquela sessão, sem ser gravado no banco.
- O navegador nunca fala direto com a Steam ou o Skoob: tudo passa pelo backend.

## Fases de migração

A migração é feita uma mídia por vez, e cada recomendador antigo continua rodando até o novo empatar com ele.

1. **Inventário.** O Claude Code lê o repositório atual e lista, para cada recomendador: linguagem, dependências, banco, fontes de dados e o que cada tela faz.
2. **Esqueleto.** Repositório Recomendadores com Dockerfile, docker-compose, Makefile (up, down, restart, clean, update, logs, status), `.env.example`, página inicial com um card por mídia no Open Design, modelo comum e motor vazio.
3. **Filmes.** É o mais completo (conteúdo e usuários), então o motor sai dele. Já entram aqui a diversidade, os curtidos pesando mais e os painéis de diretores e atores.
4. **Mangás e animes.** Adaptador do AniList, continuações e o filtro de dublagem.
5. **Jogos.** Adaptador da Steam, com a página de perfil carregando primeiro e o resto em segundo plano.
6. **Livros.** Adaptador do Skoob com Open Library e Wikidata, já resolvendo títulos em português e edições repetidas.
7. **Encerramento.** Os recomendadores antigos são desligados e o projeto entra na aba Projetos do Dashboard.

Critério para passar de fase: com a mesma entrada, o novo dá recomendações iguais ou melhores que o antigo, dentro de cerca de 1 minuto.

O README diz que André idealiza, desenha, decide o conteúdo e testa o app, e que o Claude Code faz a programação. Os créditos do app trazem "Idealização e design: André".

## Decisões em aberto

- [ ] Linguagem do backend: decidir depois do inventário, pela linguagem que a maior parte do código atual já usa.
- [ ] Banco: SQLite basta para uso pessoal; PostgreSQL só se o servidor já tiver um rodando para outros projetos.
- [ ] Acesso de outras pessoas (irmão, amigos): só rede de casa, VPN ou proxy com login.
- [ ] Onde está o repositório atual dos recomendadores e com que nome.
- [ ] Perfil cruzado entre mídias (gosto por ficção científica valendo para filmes e livros): fica para depois da migração.
