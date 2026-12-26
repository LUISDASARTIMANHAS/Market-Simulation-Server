import { Router } from 'express';
import { marketSimulator } from '../services/marketSimulator.js';
import { marketRepository } from '../data/marketRepository.js';
import { http404NotFound } from '../utils/httpErrors.js';

const router = Router();

router.get('/status', (req, res) => {
  return res.status(200).json({ success: true, data: marketSimulator.getStatus() });
});

router.get('/indicators', (req, res) => {
  const window = req.query.window ? Number(req.query.window) : 30;
  const windowTicks = Number.isFinite(window) && window > 0 ? Math.min(window, 200) : 30;
  return res.status(200).json({ success: true, data: marketSimulator.getIndicators(windowTicks) });
});

router.get('/events', (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : Infinity;
  return res.status(200).json({ success: true, data: marketSimulator.getEvents(limit) });
});

router.get('/categories', async (req, res) => {
  const categories = await marketRepository.getCategories();
  const activeOnly = req.query.active === 'true';
  const data = activeOnly ? categories.filter((category) => category.active) : categories;
  return res.status(200).json({ success: true, data });
});

router.get('/tickers', async (req, res) => {
  const assets = await marketRepository.getAssets();
  const categorySlug = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  const market = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : '';
  const instrumentClass = typeof req.query.instrumentClass === 'string' ? req.query.instrumentClass.trim().toUpperCase() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const filtered = assets.filter((asset) => {
    if (categorySlug && (asset.categorySlug || 'stocks') !== categorySlug) return false;
    if (status && (asset.operationalStatus || 'active') !== status) return false;
    if (market && String(asset.market || '').toUpperCase() !== market) return false;
    if (instrumentClass && String(asset.instrumentClass || '').toUpperCase() !== instrumentClass) return false;
    if (search) {
      const haystack = `${asset.symbol} ${asset.name} ${asset.description || ''} ${asset.instrumentClass || ''} ${asset.market || ''}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
  return res.status(200).json({ success: true, data: filtered });
});

router.get('/tickers/:assetId', async (req, res) => {
  const asset = await marketRepository.getAsset(req.params.assetId);
  if (!asset) return http404NotFound(res, 'Ticker não encontrado.');
  return res.status(200).json({ success: true, data: asset });
});

export default router;
