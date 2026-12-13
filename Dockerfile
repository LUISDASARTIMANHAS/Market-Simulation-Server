FROM node:24-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-package-lock

COPY . ./
RUN mkdir -p /app/data

# MARKET_PORT=3001
# Compatibility fallback when MARKET_PORT is unset.
ENV MARKET_SIMULATION_SERVER_PORT=3001
# MARKET_SERVER_NAME=
# DISCORD_LOGS_WEBHOOK_URL=
# MARKET_NODE_ID=
ENV NODE_ENV=production
ENV MARKET_STATE_FILE=/app/data/market-state.json
ENV MARKET_DATA_DIR=/app/data
ENV MARKET_LOG_DIRECTORY=/app/data/logs
ENV MARKET_SYNC_ROLE=standalone
ENV MARKET_SYNC_INTERVAL_SECONDS=10
ENV MARKET_SYNC_TIMEOUT_MS=30000
ENV KEY_PUBLIC_API="PUBLIC-API-KEY"

EXPOSE 3001

CMD ["node", "server.js"]