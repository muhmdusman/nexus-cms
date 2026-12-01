# NEXUS CMS images. Build one target per service:
#   docker build --target web    -t nexus-web .
#   docker build --target worker -t nexus-worker .
# Configuration comes from environment variables (see .env.example). Nothing is baked into the image.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# The pnpm version is pinned by "packageManager" in package.json (CI and developers use the same one).
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY --chown=node:node . .
RUN chown node:node /app
USER node
RUN pnpm install --frozen-lockfile
# The build does not need runtime configuration or a database.
RUN pnpm --filter @nexus-cms/web build

FROM build AS worker
# ffmpeg/ffprobe transcode uploaded videos (VIDEO_DRIVER=ffmpeg, the default). Debian's build is LGPL/GPL-licensed
# system software installed from the distribution, not bundled with NEXUS.
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
USER node
ENV NODE_ENV=production
CMD ["node", "apps/worker/src/main.ts"]

FROM build AS web
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "--filter", "@nexus-cms/web", "start"]
