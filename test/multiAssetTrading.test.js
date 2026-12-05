import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { MarketRepository } from '../src/data/marketRepository.js';
import { MarketSimulator } from '../src/services/marketSimulator.js';

test('usuário compra dois tickers com posições e preços independentes', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-multi-trading-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));
  const repository = new MarketRepository(tempDir);
  await repository.upsertAsset({
    assetId: 'SIM',
    symbol: 'SIM',
    name: 'Ativo Simulado',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 100,
  });
  await repository.upsertAsset({
    assetId: 'TEST-A',
    symbol: 'TEST-A',
    name: 'Ticker A',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 20,
  });

  test('portfólio consolidado e watchlist usam dados persistidos', async (t) => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-multi-portfolio-'));
    t.after(async () => rm(tempDir, { recursive: true, force: true }));
    const repository = new MarketRepository(tempDir);
    await repository.upsertAsset({
      assetId: 'SIM',
      symbol: 'SIM',
      name: 'Ativo Simulado',
      dataSource: 'simulated',
      operationalStatus: 'active',
      currentPrice: 100,
    });
    await repository.upsertAsset({
      assetId: 'TEST-A',
      symbol: 'TEST-A',
      name: 'Ticker A',
      categorySlug: 'crypto',
      dataSource: 'simulated',
      operationalStatus: 'active',
      currentPrice: 25,
    });
    const store = { repository, save: async () => {} };
    const simulator = new MarketSimulator(store);
    simulator.initialize({ marketHistory: [], accounts: [] });
    const created = await simulator.createAccount({ username: 'portfolio_user' });
    await simulator.placeOrder(created.account.accountId, {
      side: 'BUY',
      assetId: 'TEST-A',
      amount: 100,
    });

    await simulator.updateWatchlist(created.account.accountId, {
      watchedAssetIds: ['SIM', 'TEST-A'],
      favoriteAssetIds: ['TEST-A'],
    });
    const summary = await simulator.getPortfolioSummary(created.account.accountId);
    assert.equal(summary.accountId, created.account.accountId);
    assert.ok(summary.allocatedCapital >= 0);
    assert.equal(summary.openPositionCount, 1);
    assert.equal(summary.distributionBase, summary.allocatedCapital);
    assert.ok(summary.distributionByTicker.some((ticker) => ticker.assetId === 'TEST-A'));
    assert.ok(summary.distributionByCategory.some((category) => category.category === 'crypto'));

    const account = simulator.getAccount(created.account.accountId);
    assert.deepEqual(account.watchedAssetIds, ['SIM', 'TEST-A']);
    assert.deepEqual(account.favoriteAssetIds, ['TEST-A']);
  });
  await repository.upsertAsset({
    assetId: 'TEST-B',
    symbol: 'TEST-B',
    name: 'Ticker B',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 50,
  });

  const store = {
    repository,
    save: async () => {},
  };
  const simulator = new MarketSimulator(store);
  simulator.initialize({
    marketHistory: [{ sequence: 0, price: 100, updatedAt: new Date().toISOString() }],
    accounts: [],
  });
  const created = await simulator.createAccount({ username: 'multi_trader' });
  const accountId = created.account.accountId;

  const orderA = await simulator.placeOrder(accountId, {
    side: 'BUY',
    assetId: 'TEST-A',
    amount: 100,
  });
  const orderB = await simulator.placeOrder(accountId, {
    side: 'BUY',
    assetId: 'TEST-B',
    amount: 200,
  });

  assert.equal(orderA.order.assetId, 'TEST-A');
  assert.equal(orderA.order.executionPrice, 20);
  assert.equal(orderB.order.assetId, 'TEST-B');
  assert.equal(orderB.order.executionPrice, 50);
  assert.ok(orderA.order.amount !== orderB.order.amount);

  const account = simulator.getAccount(accountId);
  assert.ok(account.positionsByAsset['TEST-A'].quantity > 0);
  assert.ok(account.positionsByAsset['TEST-B'].quantity > 0);
  assert.equal(account.positionsByAsset['TEST-A'].positions[0].buyPrice, 20);
  assert.equal(account.positionsByAsset['TEST-B'].positions[0].buyPrice, 50);

  await assert.rejects(
    () => simulator.placeOrder(accountId, {
      side: 'BUY',
      assetId: 'TEST-A',
      amount: 1000,
      clientOrderId: 'insufficient-balance',
    }),
    /Saldo virtual insuficiente/,
  );
});

test('ordem duplicada e ticker indisponível são rejeitados', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-multi-rules-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));
  const repository = new MarketRepository(tempDir);
  await repository.upsertAsset({
    assetId: 'TEST-C',
    symbol: 'TEST-C',
    name: 'Ticker C',
    dataSource: 'external',
    operationalStatus: 'active',
    currentPrice: 10,
  });
  await repository.upsertAsset({
    assetId: 'TEST-D',
    symbol: 'TEST-D',
    name: 'Ticker D',
    dataSource: 'simulated',
    operationalStatus: 'inactive',
    currentPrice: 10,
  });
  const store = { repository, save: async () => {} };
  const simulator = new MarketSimulator(store);
  simulator.initialize({ marketHistory: [], accounts: [] });
  const created = await simulator.createAccount({ username: 'rules_trader' });

  await assert.rejects(
    () => simulator.placeOrder(created.account.accountId, { side: 'BUY', assetId: 'TEST-C', amount: 10 }),
    /indisponível/,
  );
  await assert.rejects(
    () => simulator.placeOrder(created.account.accountId, { side: 'BUY', assetId: 'TEST-D', amount: 10 }),
    /indisponível/,
  );

  await repository.upsertAsset({
    assetId: 'TEST-D',
    symbol: 'TEST-D',
    name: 'Ticker D',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 10,
  });
  await simulator.placeOrder(created.account.accountId, {
    side: 'BUY',
    assetId: 'TEST-D',
    amount: 10,
    clientOrderId: 'unique-request',
  });
  await assert.rejects(
    () => simulator.placeOrder(created.account.accountId, {
      side: 'BUY',
      assetId: 'TEST-D',
      amount: 10,
      clientOrderId: 'unique-request',
    }),
    /duplicada/,
  );
});
