# Builds Inbox-to-Order with every dependency pre-installed so the checks run fully offline:
#   docker build -f .oss-scanner/Dockerfile -t oss-inbox-to-order .
#   docker run --rm --network none oss-inbox-to-order          # runs .oss-scanner/test.sh
# Bun matches CI (.github/workflows/ci.yml); Node 22 matches .nvmrc. The API tests run in the
# workerd runtime that @cloudflare/vitest-pool-workers installs from npm, so no Cloudflare account
# and no model API key is needed.
FROM oven/bun:1.4.4 AS bun

FROM node:22-bookworm-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile
ENV CI=1
# Warm-up run: fails the build early if anything still wants the network.
RUN sh .oss-scanner/test.sh
CMD ["sh", ".oss-scanner/test.sh"]
