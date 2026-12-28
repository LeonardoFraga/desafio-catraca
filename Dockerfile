FROM node:24.24.0-alpine3.25 AS base
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./

FROM base AS app
RUN npm ci --omit=dev
COPY --chown=node:node db ./db
COPY --chown=node:node src ./src
USER node
CMD ["node", "src/server.ts"]

FROM base AS gates
RUN npm ci
COPY tsconfig.json ./
COPY db ./db
COPY src ./src
COPY test ./test
CMD npx tsc && node --test --test-reporter=spec 'test/**/*.test.ts'
