# syntax=docker/dockerfile:1

# Node 22 to match .nvmrc. Alpine because nothing here compiles native modules —
# the image parsing is done by hand precisely so no image library is needed.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_* is replaced with a literal at build time, not read at run time.
# Here that lands in the server bundle — a production build has the address
# baked into four server chunks — and it also decides the image optimiser's
# allowed hosts. Changing it later means rebuilding, which is why it is a build
# argument and not only an environment variable.
ARG NEXT_PUBLIC_PB_URL="http://127.0.0.1:8090"
ENV NEXT_PUBLIC_PB_URL=${NEXT_PUBLIC_PB_URL}
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Emptied, then recreated. Next's file tracing pulls the whole `data` directory
# into the standalone output, and that directory holds the gateway key, the
# shop secrets and live Instagram tokens — so a build whose context included it
# would bake real credentials into a layer. `.dockerignore` already keeps it
# out; this makes the image safe even if that fails or is edited away.
RUN rm -rf /app/data && mkdir -p /app/data && chown nextjs:nodejs /app/data
VOLUME /app/data

USER nextjs
EXPOSE 3000

# Hits a page rather than a bare port: the container being up says nothing
# about Next having finished starting.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/prijava').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
