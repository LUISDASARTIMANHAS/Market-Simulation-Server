import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { account } from '../domain/account.js';
import { asset } from '../domain/asset.js';
import { category } from '../domain/category.js';
import { event } from '../domain/marketEvent.js';
import { history } from '../domain/marketHistory.js';
import { marketState } from '../domain/marketState.js';
import { order } from '../domain/order.js';
import { portifolio } from '../domain/portifolio.js';
import { position } from '../domain/positions.js';
import { trade } from '../domain/trade.js';
import { MarketRepository } from '../src/data/marketRepository.js';
import {
  calculateMarketEvent,
} from '../src/services/marketEventService.js';
import {
  normalizeMarketAccounts,
  normalizeMarketHistory,
} from '../src/services/marketStateService.js';

test('repository restores persisted records as domain entities', async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'market-domain-models-'));
  t.after(async () => rm(dataDir, { recursive: true, force: true }));

  const repository = new MarketRepository(dataDir);
  const timestamp = new Date().toISOString();
  await repository.saveFullSnapshot({
    categories: [{
      categoryId: 'cat-stocks',
      name: 'Stocks',
      description: 'Equities',
      slug: 'stocks',
      active: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    }],
    accounts: [{
      accountId: 'account-1',
      username: 'trader',
      keyHash: 'a'.repeat(64),
      balance: 100,
      createdAt: timestamp,
    }],
    assets: [{
      assetId: 'SIM',
      symbol: 'SIM',
      name: 'Simulated asset',
      currentPrice: 100,
      market: 'SIMULATED',
      instrumentClass: 'SIMULATED',
      referencePrice: 100,
      volatility: 0.01,
    }],
    portfolios: [{
      accountId: 'account-1',
      assetId: 'SIM',
      quantity: 1,
      positions: [{ positionId: 'position-1', quantity: 1 }],
    }],
    orders: [{
      orderId: 'order-1',
      accountId: 'account-1',
      side: 'BUY',
      quantity: 1,
      price: 100,
    }],
    trades: [{
      tradeId: 'trade-1',
      accountId: 'account-1',
      side: 'BUY',
      quantity: 1,
      price: 100,
      total: 100,
    }],
    marketHistory: [{
      assetId: 'SIM',
      sequence: 1,
      price: 100,
      updatedAt: timestamp,
    }],
    marketEvents: [{
      eventId: 'event-1',
      assetId: 'SIM',
      category: 'General',
      title: 'Market event',
      impactPercent: 1,
      occurredAt: timestamp,
    }],
    marketState: {
      currentPrice: 100,
      sequence: 1,
      totalVolume: 0,
      buyVolume: 0,
      sellVolume: 0,
    },
  });

  const state = await repository.loadFullMarketState();
  assert.ok(state.categories[0] instanceof category);
  assert.ok(state.accounts[0] instanceof account);
  assert.equal(state.accounts[0].createdAt, timestamp);
  assert.ok(state.assets[0] instanceof asset);
  assert.equal(state.assets[0].market, 'SIMULATED');
  assert.equal(state.assets[0].referencePrice, 100);
  assert.ok(state.portfolios[0] instanceof portifolio);
  assert.ok(state.portfolios[0].positions[0] instanceof position);
  assert.ok(state.orders[0] instanceof order);
  assert.ok(state.trades[0] instanceof trade);
  assert.ok(state.marketHistory[0] instanceof history);
  assert.ok(state.marketEvents[0] instanceof event);
  assert.ok(state.marketState instanceof marketState);
});

test('market services keep normalized state and generated ticks as domain entities', () => {
  const timestamp = new Date().toISOString();
  const accounts = normalizeMarketAccounts([{
    accountId: 'account-1',
    username: 'trader',
    keyHash: 'a'.repeat(64),
    balance: 100,
    assetBalance: 1,
    averagePrice: 100,
    positions: [{
      positionId: 'position-1',
      orderId: 'order-1',
      buyPrice: 100,
      quantity: 1,
      initialQuantity: 1,
      totalCost: 100,
      createdAt: timestamp,
    }],
    positionsByAsset: {
      SIM: {
        quantity: 1,
        averagePrice: 100,
        realizedProfit: 0,
        positions: [{
          positionId: 'position-1',
          orderId: 'order-1',
          buyPrice: 100,
          quantity: 1,
          initialQuantity: 1,
          totalCost: 100,
          createdAt: timestamp,
        }],
      },
    },
    history: [{
      orderId: 'order-1',
      accountId: 'account-1',
      side: 'BUY',
      quantity: 1,
      price: 100,
      total: 100,
    }],
  }]);

  assert.ok(accounts.get('account-1') instanceof account);
  assert.ok(accounts.get('account-1').positions[0] instanceof position);
  assert.ok(accounts.get('account-1').positionsByAsset.SIM instanceof portifolio);
  assert.ok(accounts.get('account-1').positionsByAsset.SIM.positions[0] instanceof position);
  assert.ok(accounts.get('account-1').history[0] instanceof order);

  const normalizedHistory = normalizeMarketHistory([{
    assetId: 'SIM',
    sequence: 1,
    price: 100,
    updatedAt: timestamp,
  }]);
  assert.ok(normalizedHistory[0] instanceof history);

  const { tick, event: generatedEvent } = calculateMarketEvent(
    normalizedHistory[0],
    [{
      category: 'General',
      title: 'Market event',
      description: 'Test event',
      minImpact: 1,
      maxImpact: 1,
    }],
  );
  assert.ok(tick instanceof history);
  assert.ok(generatedEvent instanceof event);
  assert.equal(generatedEvent.assetId, 'SIM');
});
