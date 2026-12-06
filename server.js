import "dotenv/config";
import express from "express";
import os from "node:os";
import { discordLogs, fetchGetAsync } from "npm-package-nodejs-utils-lda";

import { registerServerRoutes } from "./rotas-manager.js";
import { marketSimulator } from "./src/services/marketSimulator.js";
import { marketStateStore } from "./src/services/stateStore.js";
import { MarketSyncService } from "./src/services/marketSyncService.js";
import { registerSyncService } from "./src/services/clusterRegistry.js";
import { multiTickerManager } from "./src/services/multiTickerRuntime.js";

import { MAX_HTTP_TRANSFER_BYTES } from "./src/utils/httpLimits.js";
import { logger } from "./src/utils/logger.js";

const app = express();
const PORT = Number(
  process.env.MARKET_PORT || process.env.MARKET_SIMULATION_SERVER_PORT || 3001,
);
const HOST = "::";
const syncService = new MarketSyncService({
  store: marketStateStore,
  simulator: marketSimulator,
  nodePort: PORT,
});

registerSyncService(syncService);

if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY);

function formatInitialConfiguration(configuration) {
  const labels = {
    port: "Porta HTTP",
    role: "Papel",
    nodeId: "ID do node",
    syncMode: "Modo de sincronização",
    masterUrl: "URL do master",
    syncIntervalMs: "Intervalo de sincronização (ms)",
    syncTimeoutMs: "Timeout de sincronização (ms)",
    maxJsonTransferBytes: "Limite JSON (bytes)",
    stateFile: "Arquivo de estado",
    dataDirectory: "Diretório de dados",
    logDirectory: "Diretório de logs",
    trustProxyEnabled: "Proxy confiável ativo",
  };
  const entries = Object.entries(configuration).map(([key, value]) => [
    labels[key] || key,
    value,
  ]);
  const labelWidth = Math.max(...entries.map(([label]) => label.length));
  const rows = entries.map(([label, value]) => {
    const formattedValue =
      value === null
        ? "não aplicável"
        : String(value).replace(/[\r\n]/g, "\\n");
    return `  ${label.padEnd(labelWidth)} | ${formattedValue}`;
  });
  return [
    "=== Configuração inicial do servidor ===",
    ...rows,
    "========================================",
  ].join("\n");
}

function getInitialConfiguration() {
  return {
    port: PORT,
    role: syncService.role,
    nodeId: syncService.nodeId,
    syncMode: syncService.role === "node" ? syncService.syncMode : null,
    masterUrl: syncService.getMasterOrigin(),
    syncIntervalMs: syncService.intervalMs,
    syncTimeoutMs: syncService.timeoutMs,
    maxJsonTransferBytes: MAX_HTTP_TRANSFER_BYTES,
    stateFile: process.env.MARKET_STATE_FILE || "data/market-state.json",
    dataDirectory: process.env.MARKET_DATA_DIR || "data",
    logDirectory: process.env.MARKET_LOG_DIRECTORY || "data/logs",
    trustProxyEnabled: Boolean(process.env.TRUST_PROXY),
  };
}

function listen() {
  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, HOST);
    const onError = (error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(server);
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });
}

async function startServer() {
  await registerServerRoutes(app, { getRole: () => syncService.role });
  const savedState = await marketStateStore.load();
  marketSimulator.initialize(savedState);
  await multiTickerManager.initialize();
  await syncService.start();

  const adminSetup =
    syncService.role === "node"
      ? null
      : await marketSimulator.ensureAdministrator(
          process.env.MARKET_ADMIN_TOKEN,
        );
  marketSimulator.start();

  logger.info("market.state_restored", {
    historyEntries: Array.isArray(savedState.marketHistory)
      ? savedState.marketHistory.length
      : 0,
    accounts: Array.isArray(savedState.accounts)
      ? savedState.accounts.length
      : 0,
  });

  const retryIntervalMs = 15000;
  let attempt = 0;
  while (true) {
    attempt += 1;
    let server;
    try {
      server = await listen();
    } catch (error) {
      logger.error("server.start_failed", {
        attempt,
        retryInMs: retryIntervalMs,
        message: error.message,
      });
      await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
      continue;
    }

    const address = server.address();
    const host =
      typeof address === "object" && address ? address.address : HOST;
    const port = typeof address === "object" && address ? address.port : PORT;
    const displayHost = host.includes(":") ? `[${host}]` : host;

    if (adminSetup) {
      console.log(
        `ADMIN API TOKEN (guarde em local seguro): ${adminSetup.apiKey}`,
      );
      console.log(
        `Administrador pronto: ${adminSetup.accountId}. O token não é armazenado em texto puro.`,
      );
    } else {
      logger.info("server.node_mode", { masterUrl: syncService.masterUrl });
    }

    logger.info("server.started", {
      host,
      port,
      marketStatusUrl: `http://localhost:${port}/api/market/status`,
      stateFile: process.env.MARKET_STATE_FILE || "data/market-state.json",
    });

    console.log("Servidor rodando em http://localhost:%s", port);

    let ipDetails = "Consulta ao ifconfig.me/all indisponível.";
    try {
      const response = await fetchGetAsync("https://ifconfig.me/all");
      ipDetails = response.data;
      console.log("IP Obtido:", ipDetails);
    } catch (error) {
      logger.warn("server.public_ip_lookup_failed", { message: error.message });
    }

    if (process.env.DISCORD_LOGS_WEBHOOK_URL) {
      discordLogs(
        "START",
        `
					PINGOBRAS S.A SERVER #${os.hostname()} INICIADO COM SUCESSO!
					${os.machine()} - ${os.platform()} - ${os.arch()}
					http://${displayHost}:${port}
					ESTATISTICAS DO IFCONFIG.ME/ALL:
					${ipDetails}
					`,
      );
    }

    return server;
  }
}

const initialConfiguration = getInitialConfiguration();
console.log(formatInitialConfiguration(initialConfiguration));
logger.info("server.initial_configuration", initialConfiguration);

startServer();
