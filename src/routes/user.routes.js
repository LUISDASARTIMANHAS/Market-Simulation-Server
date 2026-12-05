import { Router } from 'express';
import { marketSimulator } from '../services/marketSimulator.js';
import { requireApiAccount } from './routeMiddleware.js';

const router = Router();

router.get('/', requireApiAccount, (req, res) => {
  return res.status(200).json({
    success: true,
    data: { account: marketSimulator.getAccount(req.marketAccountId) },
  });
});

router.get('/history', requireApiAccount, (req, res) => {
  const history = marketSimulator.getAccountHistory(req.marketAccountId);
  return res.status(200).json({ success: true, data: history });
});

router.get('/positions', requireApiAccount, (req, res) => {
  const positions = marketSimulator.getPositions(req.marketAccountId);
  return res.status(200).json({ success: true, data: positions });
});

router.get('/portfolio', requireApiAccount, (req, res) => {
  const account = marketSimulator.getAccount(req.marketAccountId);
  return res.status(200).json({
  	success: true,
  	data: {
  		accountId: req.marketAccountId,
  		balance: account?.balance || 0,
  		positionsByAsset: account?.positionsByAsset || {},
  		openPositions: account?.positionsByAsset || {},
  		history: marketSimulator.getAccountHistory(req.marketAccountId) || [],
  	},
  });
});

router.get('/portfolio/history', requireApiAccount, (req, res) => {
  const assetId = typeof req.query.assetId === 'string' ? req.query.assetId.trim() : '';
  const history = (marketSimulator.getAccountHistory(req.marketAccountId) || [])
  	.filter((trade) => !assetId || (trade.assetId || 'SIM') === assetId);
  return res.status(200).json({ success: true, data: history });
});

export default router;