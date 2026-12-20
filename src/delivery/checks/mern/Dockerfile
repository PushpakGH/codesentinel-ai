# Build with this directory as context. Never use a user project as build input.
FROM mongo:8.0@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c AS mongo
RUN mkdir /runtime && ldd /usr/bin/mongod | awk '$3 ~ /^\// {print $3}' | xargs -r cp -L -t /runtime && cp -L /lib64/ld-linux-x86-64.so.2 /runtime/
FROM node:22-bookworm-slim@sha256:33e98153370617144233984251c9a2cb01784ecedc8dad02f5f79c68ad6c247c AS deps
WORKDIR /opt/deps
COPY packages.json package.json
COPY lock.json package-lock.json
RUN npm ci --ignore-scripts --no-fund --no-audit

FROM codesentinel-python-web:1
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=deps /opt/deps /opt/deps
COPY --from=mongo /usr/bin/mongod /opt/mongo/mongod
COPY --from=mongo /runtime /opt/mongo
RUN printf '%s\n' '#!/bin/sh' 'exec /opt/mongo/ld-linux-x86-64.so.2 --library-path /opt/mongo /opt/mongo/mongod "$@"' > /usr/local/bin/mongod && chmod +x /usr/local/bin/mongod
RUN mongod --version && node /opt/deps/node_modules/vite/bin/vite.js --version
