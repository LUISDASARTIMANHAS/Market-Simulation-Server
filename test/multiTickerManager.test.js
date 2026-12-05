import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import express from 'express';
import marketRoutes from '../src/routes/marketRoutes.js';
import { MarketRepository } from '../src/data/marketRepository.js';
import { MultiTickerManager, TickerContext } from '../src/services/multiTickerManager.js';
import { SimulatedPriceProvider, UnavailablePriceProvider } from '../src/services/priceProviders.js';

test('dois tickers simulados mantêm estados e históricos independentes', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-multi-ticker-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));
  const repository = new MarketRepository(tempDir);

  await repository.upsertAsset({
    assetId: 'TEST-A',
    symbol: 'TEST-A',
    name: 'Ticker de teste A',
    categorySlug: 'digital',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 100,
  });
  await repository.upsertAsset({
    assetId: 'TEST-B',
    symbol: 'TEST-B',
    name: 'Ticker de teste B',
    categorySlug: 'crypto',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 250,
  });

  const manager = new MultiTickerManager({ repository });
  await manager.initialize();
  const contextA = manager.contexts.get('TEST-A');
  const contextB = manager.contexts.get('TEST-B');
  contextA.stop();
  contextB.stop();
  contextA.intervalMs = 20;
  contextB.intervalMs = 20;
  contextA.start();
  contextB.start();

  await new Promise((resolve) => setTimeout(resolve, 80));
  const statusA = manager.getStatus('TEST-A');
  const statusB = manager.getStatus('TEST-B');
  assert.equal(statusA.state, 'active');
  assert.equal(statusB.state, 'active');
  assert.ok(statusA.history.length > 1);
  assert.ok(statusB.history.length > 1);
  assert.ok(statusA.history.every((tick) => tick.assetId === 'TEST-A'));
  assert.ok(statusB.history.every((tick) => tick.assetId === 'TEST-B'));

  manager.pause('TEST-A');
  assert.equal(manager.getStatus('TEST-A').state, 'paused');
  assert.equal(manager.getStatus('TEST-B').state, 'active');
  assert.equal(manager.start('TEST-A'), true);
  assert.equal(manager.restart('TEST-A'), true);
  assert.equal(manager.getStatus('TEST-A').state, 'active');

  contextA.stop();
  contextB.stop();
  manager.stop('TEST-A');
  manager.stop('TEST-B');
  await new Promise((resolve) => setTimeout(resolve, 50));
});

test('ticker sem provedor permanece indisponível e não inicializa', async () => {
  const provider = new UnavailablePriceProvider();
  const context = new TickerContext({
    assetId: 'NO-SOURCE',
    symbol: 'NO-SOURCE',
    name: 'Sem fonte',
    currentPrice: 10,
  }, provider);
  assert.equal(context.state, 'unavailable');
  assert.equal(context.start(), false);
  assert.equal(context.state, 'unavailable');
});

test('inicializações duplicadas são impedidas', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-multi-duplicate-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));
  const repository = new MarketRepository(tempDir);
  await repository.upsertAsset({
    assetId: 'TEST-DUP',
    symbol: 'TEST-DUP',
    name: 'Duplicado',
    dataSource: 'simulated',
    operationalStatus: 'paused',
    currentPrice: 10,
  });
  const manager = new MultiTickerManager({ repository });
  assert.equal(await manager.initializeTicker('TEST-DUP'), true);
  assert.equal(await manager.initializeTicker('TEST-DUP'), false);
});

test('endpoints administrativos exigem autenticação', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', marketRoutes);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/market/runtime/SIM/start`, {
      method: 'POST',
    });
    assert.equal(response.status, 401);
  } finally {
    server.close();
  }
});
