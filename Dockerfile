FROM node:24-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-package-lock

COPY . ./
RUN mkdir -p /app/data

ENV MARKET_PORT=3001
# MARKET_SERVER_NAME=
# DISCORD_LOGS_WEBHOOK_URL=
# MARKET_NODE_ID=
ENV NODE_ENV=production
ENV MARKET_STATE_FILE=/app/data/market-state.json
ENV MARKET_DATA_DIR=/app/data
ENV MARKET_LOG_DIRECTORY=/app/data/logs
ENV MARKET_SYNC_ROLE=standalone
ENV MARKET_SYNC_TOKEN=TOKEN
ENV MARKET_NODE_SYNC_MODE=bidirectional
ENV MARKET_SYNC_INTERVAL_SECONDS=10
ENV MARKET_SYNC_TIMEOUT_MS=30000
ENV KEY_PUBLIC_API="PUBLIC-API-KEY"
ENV KEY_DEFAULT_ADMIN="Bearer DEFAULT-ADMIN-TOKEN"
# KEY_USER1="Bearer token do seu usuario"
# KEY_USER2="Bearer token do usuario"
# KEY_USER3="Bearer token do usuario"

EXPOSE 3001

CMD ["node", "server.js"]