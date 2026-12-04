import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { gunzipSync, gzipSync } from 'node:zlib';
import express from 'express';
import { apiErrorHandler, createApiResponseMiddleware } from '../src/middleware/apiResponse.js';
import { rejectOversizedJsonRequest } from '../src/middleware/requestSizeLimit.js';
import { compressSyncSnapshot } from '../src/middleware/syncSnapshotCompression.js';
import { MAX_HTTP_TRANSFER_BYTES } from '../src/utils/httpLimits.js';

async function startTestServer(handler) {
  const app = express();
  app.use('/api', createApiResponseMiddleware());
  app.use(compressSyncSnapshot);
  app.use('/api', rejectOversizedJsonRequest);
  app.use(express.json({ limit: MAX_HTTP_TRANSFER_BYTES }));
  app.use('/api', handler);
  app.use('/api', apiErrorHandler);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}/api`,
    close: async () => {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    },
  };
}

function makeRequest(baseUrl, pathname, { method = 'GET', headers = {}, body } = {}) {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/${pathname.replace(/^\/+/, '')}`);
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method, headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
      }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

function makeBufferRequest(baseUrl, pathname, { method = 'GET', headers = {}, body } = {}) {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/${pathname.replace(/^\/+/, '')}`);
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method, headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('requisições JSON acima de 10 MB são rejeitadas antes da leitura do corpo', () => {
  let forwardedError;
  rejectOversizedJsonRequest(
    {
      is: (contentType) => contentType === 'application/json',
      get: () => String(MAX_HTTP_TRANSFER_BYTES + 1),
    },
    {},
    (error) => { forwardedError = error; },
  );

  assert.equal(forwardedError.status, 413);
  assert.equal(forwardedError.type, 'entity.too.large');
});

test('JSON gzip descomprimido acima de 10 MB continua sendo rejeitado', async () => {
  const router = express.Router();
  router.post('/upload', (req, res) => res.json({ success: true }));
  const server = await startTestServer(router);

  try {
    const body = gzipSync(Buffer.from(JSON.stringify({
      payload: 'x'.repeat(MAX_HTTP_TRANSFER_BYTES + 100),
    })));
    assert.ok(body.length < MAX_HTTP_TRANSFER_BYTES);
    const response = await makeRequest(server.baseUrl, '/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        'Content-Length': String(body.length),
        Connection: 'close',
      },
      body,
    });
    assert.equal(response.status, 413);
    assert.match(response.body.message, /limite máximo de 10 MB/i);
  } finally {
    await server.close();
  }
});

test('download de snapshot usa gzip quando o cliente aceita compressão', async () => {
  const router = express.Router();
  router.get('/sync/snapshot', (req, res) => res.json({
    success: true,
    data: { history: Array(5000).fill({ price: 100, sequence: 1 }) },
  }));
  const server = await startTestServer(router);

  try {
    const response = await makeBufferRequest(server.baseUrl, '/sync/snapshot', {
      headers: { 'Accept-Encoding': 'gzip', Connection: 'close' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers['content-encoding'], 'gzip');
    assert.equal(Number(response.headers['content-length']), response.body.length);
    const body = JSON.parse(gunzipSync(response.body).toString('utf8'));
    assert.equal(body.success, true);
    assert.equal(body.data.history.length, 5000);
    assert.ok(response.body.length < Buffer.byteLength(JSON.stringify(body), 'utf8') / 2);

    const uncompressedResponse = await makeBufferRequest(server.baseUrl, '/sync/snapshot', {
      headers: { Connection: 'close' },
    });
    assert.equal(uncompressedResponse.status, 200);
    assert.equal(uncompressedResponse.headers['content-encoding'], undefined);
    assert.equal(
      JSON.parse(uncompressedResponse.body.toString('utf8')).data.history.length,
      5000,
    );
  } finally {
    await server.close();
  }
});

test('respostas JSON acima de 10 MB são rejeitadas com 413', async () => {
  const router = express.Router();
  router.get('/download', (req, res) => res.json({ payload: 'x'.repeat(MAX_HTTP_TRANSFER_BYTES) }));
  const server = await startTestServer(router);

  try {
    const response = await makeRequest(server.baseUrl, '/download', { headers: { Connection: 'close' } });
    assert.equal(response.status, 413);
    assert.equal(response.headers['content-disposition'], undefined);
    assert.match(response.body.message, /limite máximo de 10 MB/i);
  } finally {
    await server.close();
  }
});
