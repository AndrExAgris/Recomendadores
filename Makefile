# O container roda com o mesmo usuário de quem chama o make, para o banco em dados/ ser dele.
export USUARIO_ID := $(shell id -u)
export GRUPO_ID := $(shell id -g)

.PHONY: help up down restart clean update logs status testes

help:
	@echo "Recomendadores: comandos disponíveis"
	@echo "  make up       - sobe o container (builda se necessário; cria o .env a partir do .env.example se faltar)"
	@echo "  make down     - para e remove o container"
	@echo "  make restart  - reinicia (down + up); os logins feitos na página se perdem"
	@echo "  make clean    - para o container e apaga a imagem local (o banco em dados/ fica)"
	@echo "  make update   - baixa a última versão do repositório (se for um clone git) e reconstrói"
	@echo "  make logs     - acompanha os logs do container em tempo real"
	@echo "  make status   - mostra se o container está rodando"
	@echo "  make testes   - roda os testes num container com Node 24"

.env:
	@cp .env.example .env
	@echo "Criei o .env a partir do .env.example: preencha as chaves e rode make restart."

up: .env
	@mkdir -p dados
	docker compose up -d --build

down:
	docker compose down

restart: down up

clean:
	docker compose down -v --rmi local

update:
	@mkdir -p dados
	@if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then git pull; else echo "Pasta sem git: pulando o git pull e só reconstruindo."; fi
	docker compose up -d --build

logs:
	docker compose logs -f

status:
	docker compose ps

testes:
	docker run --rm -v "$(CURDIR)":/app:ro -w /app node:24-alpine node --test 'testes/*.test.js'
