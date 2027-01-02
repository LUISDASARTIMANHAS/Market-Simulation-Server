import "dotenv/config";
import express from "express";
import os from "node:os";
import {
  applyAutoMiddlewares,
  discordLogs,
  fetchGetAsync,
} from "npm-package-nodejs-utils-lda";

import pagesManager from "./pages.js";
import rotasManager from "./rotas-manager.js";
import { marketSimulator } from "./src/services/marketSimulator.js";
import { marketStateStore } from "./src/services/stateStore.js";
import { MarketSyncService } from "./src/services/marketSyncService.js";
import { registerSyncService } from "./src/services/clusterRegistry.js";
import { multiTickerManager } from "./src/services/multiTickerRuntime.js";
import { marketRepository } from "./src/data/marketRepository.js";
import databaseConfig, {
  databaseDriver,
  initializeSelectedDatabase,
} from "./src/config/database.dbconfig.mjs";
import { migrateMissingApiKeys } from "./src/services/apiKeyMigrationService.js";

import { MAX_HTTP_TRANSFER_BYTES } from "./src/utils/httpLimits.js";
import { logger } from "./src/utils/logger.js";
import { createHttpRequestLogger } from "./src/middleware/httpRequestLogger.js";
import { createApiResponseMiddleware } from "./src/middleware/apiResponse.js";
import { rejectOversizedJsonRequest } from "./src/middleware/requestSizeLimit.js";
import { compressSyncSnapshot } from "./src/middleware/syncSnapshotCompression.js";
import {
  httpInternalServerError,
  sendAPIError,
} from "./node_modules/npm-package-nodejs-utils-lda/src/esm/router/exceptionAPI.mjs";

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

function normalizeAuthorizationHeader(req, _res, next) {
  const authorization = req.headers.authorization;
  if (typeof authorization === "string") {
    const trimmed = authorization.trim();
    if (/^[A-Za-z0-9_-]{40,100}$/.test(trimmed)) {
      req.headers.authorization = `Bearer ${trimmed}`;
    } else if (/^bearer\s+([A-Za-z0-9_-]+)$/i.test(trimmed)) {
      req.headers.authorization = trimmed.replace(/^bearer\s+/i, "Bearer ");
    }
  }
  next();
}

function configureApp() {
  app.use(createHttpRequestLogger());
  // The library owns "/", so register the application homepage first.
  app.use(pagesManager);

  app.use(normalizeAuthorizationHeader);
  applyAutoMiddlewares(app);
  app.use(
    "/api",
    createApiResponseMiddleware({ getRole: () => syncService.role }),
  );
  app.use("/api", rejectOversizedJsonRequest);
  app.use(compressSyncSnapshot);
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json({ limit: MAX_HTTP_TRANSFER_BYTES }));
  app.use(rotasManager);
  app.use("/api", apiErrorHandler);
}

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
  await initializeSelectedDatabase();
  marketRepository.configureDatabase(databaseConfig, databaseDriver);
  marketStateStore.repository.configureDatabase(databaseConfig, databaseDriver);
  configureApp();
  const savedState = await marketStateStore.load();
  marketSimulator.initialize(savedState);
  await marketRepository.seedDefaultAssets();
  await multiTickerManager.initialize();
  await syncService.start();

  const adminSetup =
    syncService.role === "node"
      ? null
      : await marketSimulator.ensureAdministrator(
          process.env.MARKET_ADMIN_TOKEN,
        );
  const keyMigrationReport =
    syncService.role === "node"
      ? null
      : await migrateMissingApiKeys({
          repository: marketRepository,
          adminToken: process.env.MARKET_ADMIN_TOKEN || null,
          skipSystemAdmin: true,
        });
  if (keyMigrationReport && keyMigrationReport.migrated.length > 0) {
    for (const item of keyMigrationReport.migrated) {
      const updated = await marketRepository.getAccount(item.accountId);
      const inMemory = marketSimulator.accounts.get(item.accountId);
      if (updated && inMemory) {
        inMemory.keyHash = updated.keyHash;
      }
    }
    logger.info("account.api_keys_migrated_on_startup", {
      totalAccounts: keyMigrationReport.totalAccounts,
      migratedCount: keyMigrationReport.migratedCount,
      failedCount: keyMigrationReport.failedCount,
    });
  }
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
      if (adminSetup.apiKey) {
        console.log(
          `ADMIN API TOKEN (guarde em local seguro): ${adminSetup.apiKey}`,
        );
      }
      console.log(
        `Administrador pronto: ${adminSetup.accountId}. O token não é armazenado em texto puro.`,
      );
    } else {
      logger.info("server.node_mode", { masterUrl: syncService.masterUrl });
    }

    if (keyMigrationReport && keyMigrationReport.migrated.length > 0) {
      console.log(
        `\nMIGRAÇÃO DE CHAVES: ${keyMigrationReport.migratedCount} conta(s) antiga(s) receberam novas chaves (exibidas apenas uma vez):`,
      );
      for (const item of keyMigrationReport.migrated) {
        const role = item.isAdmin ? "admin" : "user";
        console.log(
          `- ${item.username} (${item.accountId}) [${role}]: Bearer ${item.apiKey}`,
        );
      }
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

function apiErrorHandler(error, req, res, next) {
  console.error("API Error:", error);
  if (res.headersSent) return next(error);

  const statusCode = Number(error.statusCode || error.status);
  const status = statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
  const requestBytes = Number(req.get("content-length"));
  const message =
    error.type === "entity.too.large"
      ? "O corpo da requisiÃ§Ã£o excede o limite mÃ¡ximo de 10 MB."
      : status < 500
        ? error.message || "RequisiÃ§Ã£o invÃ¡lida."
        : "Erro interno do servidor.";

  logger.error("api.request_failed", {
    method: req.method,
    path: req.path,
    ip: req.ip,
    requestBytes:
      Number.isSafeInteger(requestBytes) && requestBytes >= 0
        ? requestBytes
        : null,
    requestContentType: req.get("content-type") || null,
    statusCode: status,
    message: error.message,
  });

  if (status === 413) res.set("Connection", "close");
  if (status === 404) return notfound(res);
  if (status >= 500) return httpInternalServerError(res, error.message);
  return sendAPIError(res, status, error.message);
}

const initialConfiguration = getInitialConfiguration();
console.log(formatInitialConfiguration(initialConfiguration));
logger.info("server.initial_configuration", initialConfiguration);

startServer();
