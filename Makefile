# O container roda com o mesmo usuário de quem chama o make, para o banco em dados/ ser dele.
export USUARIO_ID := $(shell id -u)
export GRUPO_ID := $(shell id -g)

.PHONY: help up down restart clean update logs status testes movielens avaliar-filmes bibliotecas avaliar-jogos avaliar-animes

help:
	@echo "Recomendadores: comandos disponíveis"
	@echo "  make up       - sobe o container e espera ele responder (builda se necessário; cria o .env a partir do .env.example se faltar)"
	@echo "  make down     - para e remove o container"
	@echo "  make restart  - reinicia (down + up); os logins feitos na página se perdem"
	@echo "  make clean    - para o container e apaga a imagem local (o banco em dados/ fica)"
	@echo "  make update   - baixa a última versão do repositório (se for um clone git) e reconstrói"
	@echo "  make logs     - acompanha os logs do container em tempo real"
	@echo "  make status   - mostra se o container está rodando e se o servidor responde"
	@echo "  make testes   - roda os testes num container com Node 24"
	@echo "  make movielens - gera uma vez as relações entre filmes do MovieLens (baixa 240 MB, uns 3 minutos)"
	@echo "  make avaliar-filmes USUARIO=nome - mede o recomendador de filmes com as notas de um perfil importado"
	@echo "  make bibliotecas - gera uma vez as relações entre jogos (baixa 680 MB, uns 10 minutos, 600 MB de memória)"
	@echo "  make avaliar-jogos PERFIL=nome - mede o recomendador de jogos com um perfil público da Steam"
	@echo "  make avaliar-animes USUARIO=nome - mede os recomendadores de animes e de mangás com um perfil já carregado"

.env:
	@cp .env.example .env
	@echo "Criei o .env a partir do .env.example: preencha as chaves e rode make restart."

up: .env
	@mkdir -p dados
	docker compose up -d --build --wait --wait-timeout 60 || { echo "O servidor não respondeu. Veja o motivo:"; docker compose logs --tail 20; exit 1; }
	@echo "No ar: http://localhost:8150"

down:
	docker compose down

restart: down up

clean:
	docker compose down -v --rmi local

update:
	@mkdir -p dados
	@if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then git pull; else echo "Pasta sem git: pulando o git pull e só reconstruindo."; fi
	@$(MAKE) --no-print-directory up

logs:
	docker compose logs -f

status:
	@docker compose ps
	@wget -qO- -T 5 http://localhost:8150/api/saude 2>/dev/null || curl -fsS -m 5 http://localhost:8150/api/saude 2>/dev/null || echo "O servidor não está respondendo em http://localhost:8150 (rode make up)."
	@echo

testes:
	docker run --rm -v "$(CURDIR)":/app:ro -w /app node:24-alpine node --test 'testes/*.test.js'

# As medidas usam o src/ da pasta (não o da imagem), para medir o código que está aqui.
# Fica em dados/movielens/relacoes.json.gz; o servidor só lê, e percebe sozinho quando o arquivo muda.
movielens: .env
	@mkdir -p dados
	docker compose run --rm --build --no-deps recomendadores node src/adaptadores/filmes/movielens.js

avaliar-filmes: .env
	docker compose run --rm --no-deps -v "$(CURDIR)/ferramentas":/app/ferramentas:ro -v "$(CURDIR)/src":/app/src:ro recomendadores node ferramentas/avaliar-filmes.mjs "$(USUARIO)"

# Fica em dados/bibliotecas/relacoes.json.gz, como a do MovieLens.
bibliotecas: .env
	@mkdir -p dados
	docker compose run --rm --build --no-deps recomendadores node src/adaptadores/jogos/bibliotecas.js

avaliar-jogos: .env
	docker compose run --rm --no-deps -v "$(CURDIR)/ferramentas":/app/ferramentas:ro -v "$(CURDIR)/src":/app/src:ro recomendadores node ferramentas/avaliar-jogos.mjs "$(PERFIL)"

# O AniList limita as consultas: a primeira vez leva alguns minutos; as seguintes usam o cache.
avaliar-animes: .env
	docker compose run --rm --no-deps -v "$(CURDIR)/ferramentas":/app/ferramentas:ro -v "$(CURDIR)/src":/app/src:ro recomendadores node ferramentas/avaliar-animes.mjs "$(USUARIO)"
