import { Router } from 'express';
import { multiTickerManager } from '../services/multiTickerRuntime.js';
import { requireAdministrator } from './routeMiddleware.js';
import { httpBadRequest, httpConflict, http404NotFound } from '../utils/httpErrors.js';

const router = Router();

router.get('/runtime', (req, res) => {
  const data = multiTickerManager.list().map((ticker) => ({
    assetId: ticker.assetId,
    symbol: ticker.symbol,
    name: ticker.name,
    state: ticker.state,
    providerType: ticker.providerType,
    currentPrice: ticker.currentPrice,
    sequence: ticker.sequence,
    updatedAt: ticker.updatedAt,
  }));
  return res.status(200).json({ success: true, data });
});

router.get('/runtime/:assetId', (req, res) => {
  try {
    const ticker = multiTickerManager.getStatus(req.params.assetId);
    return res.status(200).json({
      success: true,
      data: {
        assetId: ticker.assetId,
        symbol: ticker.symbol,
        name: ticker.name,
        state: ticker.state,
        providerType: ticker.providerType,
        currentPrice: ticker.currentPrice,
        sequence: ticker.sequence,
        updatedAt: ticker.updatedAt,
        history: ticker.history,
        indicators: ticker.indicators,
        metrics: ticker.metrics,
      },
    });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.post('/runtime/:assetId/start', requireAdministrator, (req, res) => {
  try {
    const started = multiTickerManager.start(req.params.assetId);
    return res.status(started ? 200 : 409).json({
      success: started,
      data: started ? multiTickerManager.getStatus(req.params.assetId) : null,
      message: started ? undefined : 'Ticker já iniciado ou provedor indisponível.',
    });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.post('/runtime/:assetId/pause', requireAdministrator, (req, res) => {
  try {
    const paused = multiTickerManager.pause(req.params.assetId);
    if (!paused) return httpConflict(res, 'Ticker não está ativo.');
    return res.status(200).json({ success: true, data: multiTickerManager.getStatus(req.params.assetId) });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.post('/runtime/:assetId/restart', requireAdministrator, (req, res) => {
  try {
    const restarted = multiTickerManager.restart(req.params.assetId);
    if (!restarted) return httpConflict(res, 'Ticker não pôde ser reiniciado.');
    return res.status(200).json({ success: true, data: multiTickerManager.getStatus(req.params.assetId) });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.post('/runtime/:assetId/stop', requireAdministrator, (req, res) => {
  try {
    multiTickerManager.stop(req.params.assetId);
    return res.status(200).json({ success: true, data: multiTickerManager.getStatus(req.params.assetId) });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.get('/runtime-admin/metrics', requireAdministrator, (req, res) => {
  return res.status(200).json({ success: true, data: multiTickerManager.getMetrics() });
});

router.get('/runtime-admin/:assetId', requireAdministrator, (req, res) => {
  try {
    return res.status(200).json({ success: true, data: multiTickerManager.getStatus(req.params.assetId) });
  } catch (error) {
    if (error.statusCode === 404) return http404NotFound(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

export default router;
