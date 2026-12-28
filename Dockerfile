FROM node:24.24.0-alpine3.25 AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS app
RUN npm ci --omit=dev
COPY db ./db
COPY src ./src
USER node
CMD ["node", "src/server.ts"]

FROM base AS gates
RUN npm ci
COPY tsconfig.json ./
COPY db ./db
COPY src ./src
COPY test ./test
CMD npx tsc && node --test --test-reporter=spec 'test/**/*.test.ts'
