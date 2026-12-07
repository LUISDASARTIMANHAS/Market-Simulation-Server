import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from '../public/src/js/common.js';

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globalThis[name];
}

test('browser API requests include fresh anti-replay headers and surface library errors', async () => {
  const globalNames = ['fetch', 'localStorage', 'sessionStorage'];
  const originalGlobals = new Map(
    globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  const requests = [];
  const storedKeys = { apiKey: '' };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => storedKeys.apiKey },
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: () => null },
  });
  globalThis.fetch = async (url, options) => {
    requests.push({ url, headers: new Headers(options.headers) });
    return new Response(JSON.stringify({ success: true, data: {} }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await request('/market/status');
    await request('/market/status');
    assert.equal(requests[0].headers.get('authorization'), 'Bearer public-client');

    storedKeys.apiKey = 'browser-test-api-key';
    await request('/account');
    assert.equal(
      requests[2].headers.get('authorization'),
      'Bearer browser-test-api-key',
    );

    const nonces = requests.map(({ headers }) => headers.get('x-nonce'));
    assert.ok(nonces.every((nonce) => /^[0-9a-f]{32}$/.test(nonce)));
    assert.equal(new Set(nonces).size, requests.length);
    for (const { headers } of requests) {
      const timestamp = Number(headers.get('x-timestamp'));
      assert.ok(Number.isSafeInteger(timestamp));
      assert.ok(Math.abs(Date.now() - timestamp) < 5000);
    }

    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: 'Timestamp expirado.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
    await assert.rejects(
      request('/market/status'),
      { message: 'Timestamp expirado.' },
    );
  } finally {
    for (const [name, descriptor] of originalGlobals) {
      restoreGlobal(name, descriptor);
    }
  }
});
