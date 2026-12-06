// ROTAS MANAGER, NÃO USAR LOGICA AQUI, APENAS GERENCIAR AS ROTAS E CHAMAR AS FUNÇÕES DE OUTROS ARQUIVOS, SISTEMA CONTROLADOR DE ROTAS, DELEGA ROTAS ALTAS PARA ARQUIVOS ESPECIFICOS API/FUNÇÃO, MANTENHA O COMENTARIO DE ORIENTAÇÃO
// POR EXEMPLO router.use("/api/ENDPOINT",arquivoDeCrudDeRotas);
import cors from "cors";
import express, { Router } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	httpInternalServerError,
	httpNotFound,
	sendAPIError,
} from "./node_modules/npm-package-nodejs-utils-lda/src/esm/router/exceptionAPI.mjs";
import { logger } from "./src/utils/logger.js";
import { MAX_HTTP_TRANSFER_BYTES } from "./src/utils/httpLimits.js";
import { rejectOversizedJsonRequest } from "./src/middleware/requestSizeLimit.js";
import { compressSyncSnapshot } from "./src/middleware/syncSnapshotCompression.js";
import { createHttpRequestLogger } from "./src/middleware/httpRequestLogger.js";
import { createApiResponseMiddleware } from "./src/middleware/apiResponse.js";

import adminRoutes from "./src/routes/admin.routes.js";
import adminAnalyticsRoutes from "./src/routes/adminAnalytics.routes.js";
import authRoutes from "./src/routes/auth.routes.js";
import accountsRoutes from "./src/routes/accounts.routes.js";
import backupRoutes from "./src/routes/backups.routes.js";
import marketRoutes from "./src/routes/market.routes.js";
import ordersRoutes from "./src/routes/orders.routes.js";
import userRoutes from "./src/routes/user.routes.js";
import syncRoutes from "./src/routes/sync.routes.js";
import clusterRoutes from "./src/routes/cluster.routes.js";
import adminCatalogRoutes from "./src/routes/adminCatalog.routes.js";
import multiTickerRoutes from "./src/routes/multiTicker.routes.js";

const router = Router();

router.use("/sync", syncRoutes);
router.use("/market", marketRoutes);
router.use("/backup", backupRoutes);
router.use("/accounts", accountsRoutes);
router.use("/admin/accounts", adminRoutes);
router.use("/admin/analytics", adminAnalyticsRoutes);
router.use("/admin/cluster", clusterRoutes);
router.use("/admin/catalog", adminCatalogRoutes);
router.use("/market", multiTickerRoutes);
router.use("/account", userRoutes);
router.use("/account", authRoutes);
router.use("/orders", ordersRoutes);

function sendLibraryException(res, exceptionHandler) {
	const sendJson = res.json.bind(res);
	res.json = (payload) =>
		sendJson({
			success: false,
			message: payload?.error || "Erro interno do servidor.",
		});

	try {
		exceptionHandler();
	} finally {
		res.json = sendJson;
	}
}

function apiNotFound(req, res) {
	sendLibraryException(res, () => {
		httpNotFound(res, "Rota da API não encontrada.");
	});
}

function apiErrorHandler(error, req, res, next) {
	if (res.headersSent) return next(error);

	const statusCode = Number(error.statusCode || error.status);
	const status = statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
	const requestBytes = Number(req.get("content-length"));
	const message =
		error.type === "entity.too.large"
			? "O corpo da requisição excede o limite máximo de 10 MB."
			: status < 500
				? error.message || "Requisição inválida."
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
	sendLibraryException(res, () => {
		if (status === 404) return httpNotFound(res, message);
		if (status >= 500) return httpInternalServerError(res, message);
		return sendAPIError(res, status, message);
	});
}

export async function registerServerRoutes(app, { getRole }) {
	const { applyAutoMiddlewares } = await import("npm-package-nodejs-utils-lda");
	const rootDirectory = path.dirname(fileURLToPath(import.meta.url));
	const publicDirectory = path.join(rootDirectory, "public");

	app.use((req, res, next) => {
		const headers = {
			title: "PINGOBRAS S.A SERVER #01",
			description: "SERVIDOR DE GERENCIAMENTO GERAL DA PINGOBRAS.",
			"og:title": "PINGOBRAS S.A SERVER #01",
			"og:description": "SERVIDOR DE GERENCIAMENTO GERAL DA PINGOBRAS.",
			"og:image": "URL da imagem",
			"og:url": req.originalUrl,
		};

		res.set("title", headers.title);
		res.set("description", headers.description);
		res.set("url", req.originalUrl);
		res.set("seoTags", JSON.stringify(headers));
		next();
	});

	app.use(createHttpRequestLogger());
	app.use("/api", cors());
	app.use("/api", createApiResponseMiddleware({ getRole }));
	app.use("/api", rejectOversizedJsonRequest);
	app.use(compressSyncSnapshot);
	app.use(express.urlencoded({ extended: true }));
	app.use(express.json({ limit: MAX_HTTP_TRANSFER_BYTES }));
	app.use("/api", router);
	app.use("/api", apiNotFound);
	app.use("/api", apiErrorHandler);

	app.get("/", (req, res) => {
		res.sendFile(path.join(publicDirectory, "index.html"));
	});

	applyAutoMiddlewares(app);

	app.get(
		[
			"/dashboard.html",
			"/wallet.html",
			"/buy.html",
			"/sell.html",
			"/login.html",
			"/admin.html",
			"/cluster.html",
		],
		(req, res) => {
			res.redirect(301, req.path.replace(/\.html$/, ""));
		},
	);
	app.use(express.static(publicDirectory, { index: "index.html" }));

	return app;
}

export default router;
