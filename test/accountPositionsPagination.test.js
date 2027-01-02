import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { hashApiKey } from '../src/services/authenticationService.js';
import { MarketSimulator } from '../src/services/marketSimulator.js';
import { marketSimulator } from '../src/services/marketSimulator.js';
import userRoutes from '../src/routes/user.routes.js';

const createLot = (assetId, index) => ({
  positionId: `${assetId}-${index}`,
  orderId: `order-${assetId}-${index}`,
  buyPrice: 10,
  quantity: 1,
  initialQuantity: 1,
  totalCost: 10,
  createdAt: '2026-01-01T00:00:00.000Z',
});

test('account position responses page lots and support filtering by asset', () => {
  const simulator = new MarketSimulator({ repository: {}, save: async () => {} });
  simulator.initialize({
    marketHistory: [{
      sequence: 1,
      price: 100,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }],
    accounts: [{
      accountId: 'pagination-account',
      username: 'pagination-user',
      keyHash: 'a'.repeat(64),
      isAdmin: false,
      isSystemAdmin: false,
      balance: 100,
      assetBalance: 90000,
      averagePrice: 10,
      positions: Array.from({ length: 90000 }, (_, index) => createLot('SIM', index)),
      positionsByAsset: {
        'BTC-USD': {
          quantity: 2,
          averagePrice: 10,
          positions: [createLot('BTC-USD', 0), createLot('BTC-USD', 1)],
        },
      },
      history: [],
    }],
  });

  const page = simulator.getAccount('pagination-account', {
    positionsLimit: 100,
    positionsOffset: 100,
  });
  assert.equal(page.positions.length, 100);
  assert.equal(page.positions[0].positionId, 'SIM-100');
  assert.equal(page.positions.at(-1).positionId, 'SIM-199');
  assert.equal(page.positionsPagination.total, 90002);
  assert.equal(page.positionsPagination.hasMore, true);

  const filteredPage = simulator.getAccount('pagination-account', {
    positionsLimit: 100,
    positionsOffset: 1,
    assetId: 'BTC-USD',
  });
  assert.deepEqual(filteredPage.positions, []);
  assert.deepEqual(
    filteredPage.positionsByAsset['BTC-USD'].positions.map(({ positionId }) => positionId),
    ['BTC-USD-1'],
  );
  assert.equal(filteredPage.positionsPagination.total, 2);
  assert.equal(filteredPage.positionsPagination.hasMore, false);
});

test('GET /api/account caps lot payloads and returns requested pages', async (t) => {
  const apiKey = 'pagination-api-key-'.padEnd(48, 'x');
  marketSimulator.initialize({
    marketHistory: [{
      sequence: 1,
      price: 100,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }],
    accounts: [{
      accountId: 'http-pagination-account',
      username: 'http-pagination-user',
      keyHash: hashApiKey(apiKey),
      isAdmin: false,
      isSystemAdmin: false,
      balance: 100,
      assetBalance: 90000,
      averagePrice: 10,
      positions: Array.from({ length: 90000 }, (_, index) => createLot('SIM', index)),
      positionsByAsset: {},
      history: [],
    }],
  });

  const app = express();
  app.use('/api/account', userRoutes);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  await new Promise((resolve) => server.once('listening', resolve));

  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/account?positionsLimit=1000`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data.account.positions.length, 100);
  assert.equal(body.data.account.positionsPagination.limit, 100);
  assert.equal(body.data.account.positionsPagination.total, 90000);
  assert.equal(body.data.account.positionsPagination.hasMore, true);
});
