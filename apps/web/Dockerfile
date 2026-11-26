FROM node:26-alpine AS build

WORKDIR /app

RUN npm install -g pnpm@10.24.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
COPY packages/wm/package.json packages/wm/package.json
RUN pnpm install --frozen-lockfile

COPY apps/web apps/web
COPY packages packages

RUN pnpm --filter @forge/web build

FROM node:26-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /app/apps/web/build ./build
COPY --from=build /app/apps/web/package.json ./package.json

USER node
EXPOSE 3000
CMD ["node", "build"]
