import { Router } from 'express';
import { marketRepository } from '../data/marketRepository.js';
import { requireAdministrator } from './routeMiddleware.js';
import { httpBadRequest, httpConflict, http404NotFound, httpInternalServerError } from '../utils/httpErrors.js';
import { multiTickerManager } from '../services/multiTickerRuntime.js';

const router = Router();

router.get('/categories', requireAdministrator, async (req, res) => {
  const categories = await marketRepository.getCategories();
  return res.status(200).json({ success: true, data: { categories } });
});

router.post('/categories', requireAdministrator, async (req, res) => {
  try {
    const category = await marketRepository.upsertCategory(req.body || {});
    return res.status(201).json({ success: true, data: { category } });
  } catch (error) {
    if (/Já existe/.test(error.message)) return httpConflict(res, error.message);
    if (/obrigatórios|inválida/.test(error.message)) return httpBadRequest(res, error.message);
    return httpInternalServerError(res, error, 'Não foi possível criar a categoria.');
  }
});

router.patch('/categories/:categoryId', requireAdministrator, async (req, res) => {
  try {
    const categories = await marketRepository.getCategories();
    const existing = categories.find((category) => category.categoryId === req.params.categoryId);
    if (!existing) return http404NotFound(res, 'Categoria não encontrada.');
    const category = await marketRepository.upsertCategory({
      ...existing,
      ...(req.body || {}),
      categoryId: existing.categoryId,
    });
    return res.status(200).json({ success: true, data: { category } });
  } catch (error) {
    if (/Já existe/.test(error.message)) return httpConflict(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.get('/tickers', requireAdministrator, async (req, res) => {
  const tickers = await marketRepository.getAssets();
  return res.status(200).json({ success: true, data: { tickers } });
});

router.post('/tickers', requireAdministrator, async (req, res) => {
  try {
    const ticker = await marketRepository.upsertAsset(req.body || {});
    await multiTickerManager.initializeTicker(ticker.assetId);
    if (ticker.operationalStatus === 'active') {
      multiTickerManager.start(ticker.assetId);
    }
    return res.status(201).json({ success: true, data: { ticker } });
  } catch (error) {
    if (/Já existe/.test(error.message)) return httpConflict(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

router.patch('/tickers/:assetId', requireAdministrator, async (req, res) => {
  try {
    const existing = await marketRepository.getAsset(req.params.assetId);
    if (!existing) return http404NotFound(res, 'Ticker não encontrado.');
    const ticker = await marketRepository.upsertAsset({
      ...existing,
      ...(req.body || {}),
      assetId: existing.assetId,
    });
    if (req.body?.operationalStatus === 'active') {
      multiTickerManager.start(ticker.assetId);
    } else if (req.body?.operationalStatus === 'paused') {
      multiTickerManager.pause(ticker.assetId);
    } else if (req.body?.operationalStatus === 'inactive') {
      multiTickerManager.stop(ticker.assetId);
    }
    return res.status(200).json({ success: true, data: { ticker } });
  } catch (error) {
    if (/Já existe/.test(error.message)) return httpConflict(res, error.message);
    return httpBadRequest(res, error.message);
  }
});

export default router;
