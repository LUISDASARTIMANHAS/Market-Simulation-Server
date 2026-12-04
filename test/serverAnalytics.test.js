import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import express from 'express';
import { ServerAnalyticsService } from '../src/services/serverAnalyticsService.js';
import marketRoutes from '../src/routes/marketRoutes.js';
import { logger } from '../src/utils/logger.js';

test('analytics agrega tráfego, identifica falhas de sync e redige campos sensíveis', async () => {
  const logDirectory = await mkdtemp(path.join(tmpdir(), 'market-analytics-'));
  try {
    const firstDay = [
      {
        timestamp: '2026-02-01T10:00:00.000Z',
        level: 'INFO',
        event: 'http.request',
        method: 'GET',
        path: '/api/market/status',
        requestBytes: 100,
        responseBytes: 200,
        durationMs: 4,
      },
      {
        timestamp: '2026-02-01T10:01:00.000Z',
        level: 'ERROR',
        event: 'http.request_failed',
        method: 'PUT',
        path: '/api/sync/snapshot',
        statusCode: 409,
        requestBytes: 50,
        responseBytes: 10,
        durationMs: 8,
        keyHash: 'must-not-be-returned',
        token: 'must-not-be-returned',
        message: 'Authorization: Bearer private-key',
      },
    ];
    const secondDay = [
      {
        timestamp: '2026-02-02T10:00:00.000Z',
        level: 'INFO',
        event: 'market_sync.request_completed',
        method: 'GET',
        endpoint: 'https://master.example/api/sync/snapshot',
        requestBytes: 40,
        responseBytes: 60,
        durationMs: 6,
      },
      {
        timestamp: '2026-02-02T10:01:00.000Z',
        level: 'ERROR',
        event: 'market_sync.request_failed',
        method: 'PUT',
        endpoint: 'https://master.example/api/sync/snapshot',
        requestBytes: 25,
        durationMs: 2,
      },
    ];
    await writeFile(
      path.join(logDirectory, 'market-2026-02-01.log'),
      `${firstDay.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
    );
    await writeFile(
      path.join(logDirectory, 'market-2026-02-02.log'),
      `${secondDay.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
    );
    await writeFile(path.join(logDirectory, 'market-2026-02-99.log'), '{}\n');
    await writeFile(path.join(logDirectory, 'other-file.log'), '{}\n');

    const service = new ServerAnalyticsService({ logDirectory });
    const dashboard = await service.getDashboard();
    assert.deepEqual(dashboard.availableDates, ['2026-02-02', '2026-02-01']);
    assert.equal(dashboard.summary.requests, 4);
    assert.equal(dashboard.summary.errors, 2);
    assert.equal(dashboard.summary.bytesReceived, 215);
    assert.equal(dashboard.summary.bytesSent, 270);
    assert.equal(dashboard.summary.averageDurationMs, 5);
    assert.equal(dashboard.topRoutes[0].route, 'https://master.example/api/sync/snapshot');
    assert.equal(dashboard.topRoutes[0].requests, 2);

    const logs = await service.getLogs({ date: '2026-02-01', level: 'ERROR', limit: 10 });
    assert.equal(logs.total, 1);
    assert.equal(logs.entries[0].keyHash, '[REDACTED]');
    assert.equal(logs.entries[0].token, '[REDACTED]');
    assert.equal(logs.entries[0].message, 'Authorization: Bearer [REDACTED]');

    const syncLogs = await service.getLogs({ date: '2026-02-02', type: 'sync' });
    assert.equal(syncLogs.total, 2);
    const httpLogs = await service.getLogs({ date: '2026-02-01', type: 'http' });
    assert.equal(httpLogs.total, 2);
  } finally {
    await rm(logDirectory, { recursive: true, force: true });
  }
});

test('analytics rejeita parâmetros inválidos e limita resultados', async () => {
  const logDirectory = await mkdtemp(path.join(tmpdir(), 'market-analytics-'));
  try {
    await writeFile(
      path.join(logDirectory, 'market-2026-02-01.log'),
      `${Array.from({ length: 3 }, (_, index) => JSON.stringify({
        timestamp: `2026-02-01T10:0${index}:00.000Z`,
        level: 'INFO',
        event: 'http.request',
        path: '/api/status',
      })).join('\n')}\n`,
    );
    const service = new ServerAnalyticsService({ logDirectory });
    const result = await service.getLogs({ limit: 2 });
    assert.equal(result.entries.length, 2);
    assert.equal(result.total, 3);
    assert.equal(result.hasMore, true);

    await assert.rejects(service.getLogs({ date: '../../secrets' }), { statusCode: 400 });
    await assert.rejects(service.getLogs({ level: ['ERROR'] }), { statusCode: 400 });
    await assert.rejects(service.getLogs({ type: 'unknown' }), { statusCode: 400 });
    await assert.rejects(service.getLogs({ limit: 101 }), { statusCode: 400 });
  } finally {
    await rm(logDirectory, { recursive: true, force: true });
  }
});

test('analytics lê somente a parte final de arquivos grandes e suporta diretório ausente', async () => {
  const logDirectory = await mkdtemp(path.join(tmpdir(), 'market-analytics-'));
  try {
    const entry = JSON.stringify({
      timestamp: '2026-02-01T10:00:00.000Z',
      level: 'INFO',
      event: 'http.request',
      path: '/api/final',
    });
    await writeFile(path.join(logDirectory, 'market-2026-02-01.log'), `${'x'.repeat(2 * 1024 * 1024)}\n${entry}\n`);
    const service = new ServerAnalyticsService({ logDirectory });
    const result = await service.getLogs({ date: '2026-02-01' });
    assert.equal(result.truncated, true);
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].path, '/api/final');

    const missingService = new ServerAnalyticsService({ logDirectory: path.join(logDirectory, 'missing') });
    const emptyDashboard = await missingService.getDashboard();
    assert.deepEqual(emptyDashboard.daily, []);
  } finally {
    await rm(logDirectory, { recursive: true, force: true });
  }
});

test('rotas de analytics exigem autenticação administrativa', async () => {
  const app = express();
  app.use('/api', marketRoutes);
  const server = app.listen(0);
  const originalWarn = logger.warn;
  logger.warn = () => {};
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/admin/analytics`);
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.success, false);
  } finally {
    logger.warn = originalWarn;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
