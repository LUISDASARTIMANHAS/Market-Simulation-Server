import { Router } from 'express';
import { serverAnalyticsService } from '../services/serverAnalyticsService.js';
import { logger } from '../utils/logger.js';
import { httpBadRequest, httpInternalServerError } from '../utils/httpErrors.js';
import { requireAdministrator } from './routeMiddleware.js';

const router = Router();

router.get('/', requireAdministrator, async (req, res) => {
  try {
    const analytics = await serverAnalyticsService.getDashboard();
    return res.status(200).json({ success: true, data: analytics });
  } catch (error) {
    logger.error('admin.analytics_failed', { operation: 'dashboard', errorCode: error.code || 'UNKNOWN' });
    return httpInternalServerError(res, error, 'Não foi possível carregar as métricas do servidor.');
  }
});

router.get('/logs', requireAdministrator, async (req, res) => {
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  try {
    const logs = await serverAnalyticsService.getLogs({
      date: req.query.date,
      level: req.query.level,
      type: req.query.type,
      search: req.query.search || '',
      limit,
    });
    return res.status(200).json({ success: true, data: logs });
  } catch (error) {
    if (error.statusCode === 400) return httpBadRequest(res, error.message);
    logger.error('admin.analytics_failed', { operation: 'logs', errorCode: error.code || 'UNKNOWN' });
    return httpInternalServerError(res, error, 'Não foi possível carregar os logs do servidor.');
  }
});

export default router;
