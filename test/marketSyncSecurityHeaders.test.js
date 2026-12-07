import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarketSyncService } from '../src/services/marketSyncService.js';

test('node sync requests include a fresh nonce and millisecond timestamp', async () => {
  let requestOptions;
  const service = new MarketSyncService({
    role: 'node',
    nodeId: 'header-test-node',
    masterUrl: 'https://master.example',
    token: 'test-sync-token',
    store: { state: { syncRevision: 4 } },
    simulator: {},
    fetchImpl: async (url, options) => {
      requestOptions = options;
      return new Response(JSON.stringify({ success: true, data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  await service.request('/api/sync/status');

  assert.equal(requestOptions.headers.Authorization, 'Bearer sync-service-client');
  assert.match(requestOptions.headers['X-Nonce'], /^[0-9a-f-]{36}$/);
  const timestamp = Number(requestOptions.headers['X-Timestamp']);
  assert.ok(Number.isSafeInteger(timestamp));
  assert.ok(Math.abs(Date.now() - timestamp) < 5000);
});
