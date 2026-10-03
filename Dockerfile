# One image, one process: the API serves the built web app on a single port.
# Works on Render, Fly, Railway, or any box with Docker.
#
#   docker build -t task-app .
#   docker run --rm -p 10000:10000 --env-file prod.env task-app   # needs the variables in .env.example
#
# --- build: install everything, build the web app ---------------------------------------------
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/connectors/package.json packages/connectors/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm --filter @task-app/web build

# --- runtime: production dependencies of the server only, plus the built web app ---------------
FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    PORT=10000
WORKDIR /app
RUN corepack enable

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/connectors/package.json packages/connectors/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @task-app/server...

COPY apps/server apps/server
COPY packages/connectors packages/connectors
COPY packages/shared packages/shared
COPY --from=build /app/apps/web/dist apps/web/dist

# Nothing needs root at runtime.
USER node
WORKDIR /app/apps/server
EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Migrations run automatically on boot (see src/main.ts).
CMD ["node", "--import", "tsx", "src/main.ts"]
