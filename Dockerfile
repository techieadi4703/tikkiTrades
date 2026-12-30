FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS builder
COPY . .
# Tests are left out of the image, and CI has already type-checked them.
RUN npm run build && npm prune --omit=dev

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.js ./
COPY --from=builder /app/lib/auth/socket-token.mjs ./lib/auth/socket-token.mjs
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/db/migrations ./db/migrations
USER node
EXPOSE 3000
CMD ["node", "server.js"]
