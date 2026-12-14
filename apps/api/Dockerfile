# Imagem única da api. Dois serviços usam a mesma imagem (docs/deploy.md):
#   api  → pnpm start       (HTTP, PORT)
#   jobs → pnpm start:jobs  (BullMQ)
# Build a partir da raiz do repo: docker build -f apps/api/Dockerfile .

# Node ≥ 22.18 é obrigatório (type stripping do @cp/shared; ADR 0012). Digest fixado: 22.24.0.
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Só os manifests primeiro: a camada do install fica em cache enquanto o lockfile não muda.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter api...

COPY tsconfig.base.json tsconfig.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter api exec prisma generate \
 && pnpm --filter api build

# Só as dependências de produção da api, num diretório isolado.
# O deploy copia a pasta do pacote inteira, inclusive o dist/ já compilado.
RUN pnpm --filter api deploy --prod /out \
 && test -f /out/dist/main.js && test -f /out/dist/main-jobs.js && test -f /out/dist/main-seed.js \
 && test -f /out/dist/jobs/ai/prompts/comprehension.v1.md

# ADR 0012: o Node não tira tipos de .ts dentro de node_modules. O @cp/shared fica fora
# (/app/packages/shared) e o node_modules da api aponta para ele por symlink, como no workspace.
# A única dependência do shared (zod, mesma versão fixada na api) aponta para a cópia da api.
RUN rm -rf /out/node_modules/@cp/shared \
 && ln -s /app/packages/shared /out/node_modules/@cp/shared \
 && mkdir -p /shared-deps \
 && ln -s /app/apps/api/node_modules/zod /shared-deps/zod

# O client do Prisma é gerado no node_modules; gera de novo dentro de /out.
RUN cd /out \
 && node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && rm -rf test Dockerfile vitest.config.mts vitest.e2e.config.mts \
 && chmod -R a+rX,go-w /out

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CONTENT_DIR=/app/content \
    COREPACK_HOME=/usr/local/share/corepack \
    # a imagem é imutável: as dependências foram instaladas no build; o pnpm não reinstala ao subir
    pnpm_config_verify_deps_before_run=false \
    PORT=4000
RUN corepack enable
WORKDIR /app/apps/api

COPY --from=build --chown=root:root /repo/package.json /app/package.json
COPY --from=build --chown=root:root /repo/packages/shared/package.json /app/packages/shared/package.json
COPY --from=build --chown=root:root /repo/packages/shared/src /app/packages/shared/src
COPY --from=build --chown=root:root /shared-deps /app/packages/shared/node_modules
COPY --from=build --chown=root:root /out /app/apps/api
COPY --chown=root:root content /app/content

# Baixa o pnpm do packageManager (e o binário nativo, que o pnpm 12 busca na 1ª execução)
# agora, como root: em runtime o usuário node não grava no COREPACK_HOME nem precisa de rede.
RUN cd /app && corepack install && pnpm --version

# Arquivos de root e só leitura para o processo; ele roda como "node".
USER node
EXPOSE 4000
CMD ["pnpm", "start"]
