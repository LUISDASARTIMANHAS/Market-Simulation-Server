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
import { MarketSimulator } from '../src/services/marketSimulator.js';
import { JsonStateStore } from '../src/services/stateStore.js';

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
    }, {
      assetId: 'TEST-A',
      symbol: 'TEST-A',
      name: 'Additional simulated asset',
      currentPrice: 20,
      market: 'SIMULATED',
      instrumentClass: 'SIMULATED',
      referencePrice: 20,
      volatility: 0.02,
    }],
    portfolios: [{
      accountId: 'account-1',
      assetId: 'SIM',
      quantity: 1,
      positions: [{ positionId: 'position-1', quantity: 1 }],
    }, {
      accountId: 'account-1',
      assetId: 'TEST-A',
      quantity: 2,
      averagePrice: 20,
      positions: [{ positionId: 'position-2', quantity: 2 }],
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
  const simPortfolio = state.portfolios.find((portfolio) => portfolio.assetId === 'SIM');
  assert.ok(simPortfolio instanceof portifolio);
  assert.ok(simPortfolio.positions[0] instanceof position);
  assert.ok(state.orders[0] instanceof order);
  assert.ok(state.trades[0] instanceof trade);
  assert.ok(state.marketHistory[0] instanceof history);
  assert.ok(state.marketEvents[0] instanceof event);
  assert.ok(state.marketState instanceof marketState);

  const storedState = await new JsonStateStore(path.join(dataDir, 'market-state.json')).load();
  const additionalPortfolio = storedState.accounts[0].positionsByAsset['TEST-A'];
  assert.ok(additionalPortfolio instanceof portifolio);
  assert.equal(additionalPortfolio.accountId, 'account-1');
  assert.equal(additionalPortfolio.assetId, 'TEST-A');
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

test('simulator mutations keep account positions and orders as domain entities', async () => {
  const simulator = new MarketSimulator({ save: async () => {} });
  simulator.initialize({
    marketHistory: [{
      assetId: 'SIM',
      sequence: 0,
      price: 100,
      updatedAt: new Date().toISOString(),
    }],
    accounts: [{
      accountId: 'account-1',
      username: 'trader',
      keyHash: 'a'.repeat(64),
      balance: 1000,
      assetBalance: 0,
      averagePrice: 0,
      positions: [],
      positionsByAsset: {},
      history: [],
    }],
  });

  await simulator.placeOrder('account-1', { side: 'BUY', quoteAmount: 100 });

  const accountState = simulator.accounts.get('account-1');
  assert.ok(accountState instanceof account);
  assert.ok(accountState.positions[0] instanceof position);
  assert.ok(accountState.history[0] instanceof order);
});

test('multi-asset simulator mutations retain complete portfolio domain entities', async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'market-domain-trading-'));
  t.after(async () => rm(dataDir, { recursive: true, force: true }));

  const repository = new MarketRepository(dataDir);
  await repository.upsertAsset({
    assetId: 'TEST-A',
    symbol: 'TEST-A',
    name: 'Additional simulated asset',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 20,
  });

  const simulator = new MarketSimulator({ repository, save: async () => {} });
  simulator.initialize({
    marketHistory: [{
      assetId: 'SIM',
      sequence: 0,
      price: 100,
      updatedAt: new Date().toISOString(),
    }],
    accounts: [{
      accountId: 'account-1',
      username: 'trader',
      keyHash: 'a'.repeat(64),
      balance: 1000,
      assetBalance: 0,
      averagePrice: 0,
      positions: [],
      positionsByAsset: {},
      history: [],
    }],
  });

  await simulator.placeOrder('account-1', {
    side: 'BUY',
    assetId: 'TEST-A',
    quoteAmount: 100,
  });

  const portfolioState = simulator.accounts.get('account-1').positionsByAsset['TEST-A'];
  assert.ok(portfolioState instanceof portifolio);
  assert.equal(portfolioState.accountId, 'account-1');
  assert.equal(portfolioState.assetId, 'TEST-A');
  assert.ok(portfolioState.positions[0] instanceof position);
});
