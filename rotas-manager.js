// ROTAS MANAGER, NÃƒO USAR LOGICA AQUI, APENAS GERENCIAR AS ROTAS E CHAMAR AS FUNÃ‡Ã•ES DE OUTROS ARQUIVOS, SISTEMA CONTROLADOR DE ROTAS, DELEGA ROTAS ALTAS PARA ARQUIVOS ESPECIFICOS API/FUNÃ‡ÃƒO, MANTENHA O COMENTARIO DE ORIENTAÃ‡ÃƒO
// POR EXEMPLO router.use("/api/ENDPOINT",arquivoDeCrudDeRotas);
import { Router } from "express";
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

import { notfound } from "npm-package-nodejs-utils-lda";

const router = Router();

router.use("/api/sync", syncRoutes);
router.use("/api/market", marketRoutes);
router.use("/api/backup", backupRoutes);
router.use("/api/accounts", accountsRoutes);
router.use("/api/admin/accounts", adminRoutes);
router.use("/api/admin/analytics", adminAnalyticsRoutes);
router.use("/api/admin/cluster", clusterRoutes);
router.use("/api/admin/catalog", adminCatalogRoutes);
router.use("/api/market", multiTickerRoutes);
router.use("/api/account", userRoutes);
router.use("/api/account", authRoutes);
router.use("/api/orders", ordersRoutes);

router.get("/api/apilogs", (req, res) => {
  const data = fopen(apiLogsFilePath);
  res.send(data);
});

// Rota blackhole para lidar com muitas requisições
router.use("/blackhole", (req, res) => {
  res.status(429);
  res.send("Too Many Requests // Muitas Solicitações!");
});

// Middleware para lidar com rotas não encontradas (404)
router.use((req, res) => {
  notfound(res);
});

export default router;
