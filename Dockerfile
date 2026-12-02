# Imagem da API Gestão de Consultas. Build reproduzível: npm ci usa o package-lock.json.
# docker build --build-arg VERSAO=1.16.0 --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t clinica-backend .

FROM node:22-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-alpine
ARG VERSAO=dev
ARG GIT_COMMIT=local
LABEL org.opencontainers.image.title="clinica-backend" \
      org.opencontainers.image.description="API REST da plataforma Gestão de Consultas" \
      org.opencontainers.image.source="https://github.com/clinica-consulta/clinica-backend" \
      org.opencontainers.image.version="${VERSAO}" \
      org.opencontainers.image.revision="${GIT_COMMIT}"
ENV NODE_ENV=production \
    PORT=3000 \
    GIT_COMMIT=${GIT_COMMIT}
WORKDIR /app
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY data ./data
# Roda sem privilégios de root.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# O setup cria o que faltar no banco (não apaga nada) e depois a API sobe recebendo os sinais do Docker.
CMD ["sh", "-c", "node src/seed/setup.js && exec node src/server.js"]
