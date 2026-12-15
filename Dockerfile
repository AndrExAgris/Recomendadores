# Recomendadores: Node 24 (traz o node:sqlite), sem dependências de npm.
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY web ./web
ENV HOST=0.0.0.0 PORTA=8150 DADOS=/dados NODE_ENV=production
EXPOSE 8150
# O docker-compose troca pelo usuário de quem roda o make (dono de dados/).
USER node
CMD ["node", "src/servidor.js"]
