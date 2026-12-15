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

## Estrutura

```
src/servidor.js            node:http: serve web/ e a API (/api/saude, /api/midias, /api/estado)
src/config.js              variáveis de ambiente (HOST, PORTA, DADOS e as chaves)
src/banco.js               SQLite: obras, ids_externos, criadores, registros, cache (com validade)
src/modelo.js              Obra, Registro, Perfil (JSDoc) e novaObra/novoRegistro com validação
src/sessoes.js             logins temporários em memória
src/adaptadores/contrato.js  funções do adaptador e validarAdaptador
src/adaptadores/index.js     MIDIAS_PAGINA (os 4 cartões) e o registro dos adaptadores prontos
src/motor/index.js         as 7 etapas do motor comum (vazias na fase 2)
web/                       página (Open Design em web/open-design/)
testes/                    node:test (make testes roda no Node 24 do Docker; o Node local pode ser mais velho)
```

## Código e escrita

- Português do Brasil em tudo: interface, README, comentários e identificadores.
- Créditos na interface: "Idealização e design: André". README: André idealiza, desenha, decide o conteúdo e testa; o Claude Code programa.
- Commits em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
