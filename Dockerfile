# Kineflare in one container. See docs/production.md for the settings and the checklist.
#
#   docker build --build-arg KINEFLARE_ORIGIN=https://kineflare.example.com -t kineflare .
#   docker run -d --name kineflare -p 127.0.0.1:3000:3000 -v kineflare-data:/data \
#     --env-file kineflare.env kineflare
#
# The database and every file people make live in /data: keep it on a volume and back it up
# (scripts/backup.mjs). The container listens on 3000; put an https proxy in front of it.

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Shared-link previews need the public address at build time (src/app/layout.tsx).
ARG KINEFLARE_ORIGIN=""
ENV KINEFLARE_ORIGIN=$KINEFLARE_ORIGIN
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# ffmpeg is optional: with it, uploaded and generated video gets a poster frame and a duration.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    KINEFLARE_DATA_DIR=/data
# What the server reads at run time: the build, its packages, and the folders it opens by path.
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/mock-media ./mock-media
COPY --from=build /app/seed ./seed
COPY --from=build /app/scripts/backup.mjs /app/scripts/admin.mjs ./scripts/
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
