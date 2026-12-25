# Recomendadores: Node 24 (traz o node:sqlite), sem dependências de npm.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY web ./web
ENV HOST=0.0.0.0 PORTA=8150 DADOS=/dados NODE_ENV=production
EXPOSE 8150
# make status mostra "healthy" quando o servidor responde de verdade, não só quando o processo existe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --start-interval=1s CMD wget -qO- "http://127.0.0.1:${PORTA}/api/saude" >/dev/null || exit 1
# O docker-compose troca pelo usuário de quem roda o make (dono de dados/).
USER node
CMD ["node", "src/servidor.js"]
