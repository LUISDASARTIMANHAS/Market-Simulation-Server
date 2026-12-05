// ROTAS MANAGER, NÃO USAR LOGICA AQUI, APENAS GERENCIAR AS ROTAS E CHAMAR AS FUNÇÕES DE OUTROS ARQUIVOS
// POR EXEMPLO router.use("/api/ENDPOINT",arquivoDeCrudDeRotas);
import { Router } from 'express';
import adminRoutes from './admin.routes.js';
import adminAnalyticsRoutes from './adminAnalytics.routes.js';
import authRoutes from './auth.routes.js';
import accountsRoutes from './accounts.routes.js';
import backupRoutes from './backups.routes.js';
import marketRoutes from './market.routes.js';
import ordersRoutes from './orders.routes.js';
import userRoutes from './user.routes.js';
import syncRoutes from './sync.routes.js';
import clusterRoutes from './cluster.routes.js';
import adminCatalogRoutes from './adminCatalog.routes.js';
import multiTickerRoutes from './multiTicker.routes.js';

const router = Router();
// ...
router.use('/sync', syncRoutes);
router.use('/market', marketRoutes);
router.use('/backup', backupRoutes);
router.use('/accounts', accountsRoutes);
router.use('/admin/accounts', adminRoutes);
router.use('/admin/analytics', adminAnalyticsRoutes);
router.use('/admin/cluster', clusterRoutes);
router.use('/admin/catalog', adminCatalogRoutes);
router.use('/market', multiTickerRoutes);
router.use('/account', userRoutes);
router.use('/account', authRoutes);
router.use('/orders', ordersRoutes);

export default router;
