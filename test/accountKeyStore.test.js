import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findApiKey, validateStoredApiKey } from 'npm-package-nodejs-utils-lda';
import { createAccountRecord } from '../src/services/accountCreationService.js';
import {
  formatBearerApiKey,
  rotateAccountApiKey,
  restoreAccountApiKey,
  unregisterAccountApiKey,
} from '../src/services/apiKeyService.js';
import { extractApiKeyFromAuthorization } from '../src/routes/routeMiddleware.js';

describe('Integração do cadastro e rotação de contas com apiKeyStore', () => {
  let tempDir;
  let previousKeyStorePath;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-keystore-'));
    previousKeyStorePath = process.env.KEY_STORE_PATH;
    process.env.KEY_STORE_PATH = path.join(tempDir, 'key.bin');
  });

  after(async () => {
    if (previousKeyStorePath === undefined) {
      delete process.env.KEY_STORE_PATH;
    } else {
      process.env.KEY_STORE_PATH = previousKeyStorePath;
    }
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  test('createAccountRecord registra chave de usuário comum com rotas restritas', () => {
    const accounts = new Map();
    const { account, apiKey } = createAccountRecord(accounts, { username: 'trader_store_1' });

    const stored = findApiKey(formatBearerApiKey(apiKey));
    assert.ok(stored);
    assert.equal(stored.userId, account.accountId);
    assert.equal(stored.label, 'account:trader_store_1');
    assert.deepEqual(stored.allowedRoutes, ['/api/account/*', '/api/orders/*']);
    assert.deepEqual(stored.metadata, { username: 'trader_store_1', isAdmin: false });
    assert.equal(validateStoredApiKey(formatBearerApiKey(apiKey)).valid, true);
  });

  test('createAccountRecord registra chave de administrador com allowedRoutes null', () => {
    const accounts = new Map();
    const { account, apiKey } = createAccountRecord(accounts, { username: 'admin_store_1' }, true);

    const stored = findApiKey(formatBearerApiKey(apiKey));
    assert.ok(stored);
    assert.equal(stored.userId, account.accountId);
    assert.equal(stored.label, 'account:admin_store_1');
    assert.equal(stored.allowedRoutes, null);
    assert.deepEqual(stored.metadata, { username: 'admin_store_1', isAdmin: true });
    assert.equal(validateStoredApiKey(formatBearerApiKey(apiKey)).valid, true);
  });

  test('rotateAccountApiKey desativa chave antiga, registra nova e restoreAccountApiKey reverte', () => {
    const accounts = new Map();
    const { account, apiKey: initialKey } = createAccountRecord(accounts, { username: 'rotate_store_1' });
    accounts.set(account.accountId, account);

    const initialHash = account.keyHash;
    const { apiKey: rotatedKey, previousHash, previousActiveKeyIds } = rotateAccountApiKey(account);

    assert.notEqual(rotatedKey, initialKey);
    assert.equal(previousHash, initialHash);
    assert.equal(validateStoredApiKey(formatBearerApiKey(initialKey)).valid, false);
    assert.equal(validateStoredApiKey(formatBearerApiKey(rotatedKey)).valid, true);

    restoreAccountApiKey(account, previousHash, {
      newApiKey: rotatedKey,
      previousActiveKeyIds,
    });

    assert.equal(account.keyHash, initialHash);
    assert.equal(findApiKey(formatBearerApiKey(rotatedKey)), null);
    assert.equal(validateStoredApiKey(formatBearerApiKey(initialKey)).valid, true);

    assert.equal(unregisterAccountApiKey(initialKey), true);
    assert.equal(findApiKey(formatBearerApiKey(initialKey)), null);
  });

  test('extractApiKeyFromAuthorization aceita chave pura e com prefixo Bearer', () => {
    const rawKey = '6j-L_e8R8W4RaLLvqySAHotftLax5KijG3D_ydoYgtQ';
    assert.equal(extractApiKeyFromAuthorization(rawKey), rawKey);
    assert.equal(extractApiKeyFromAuthorization(`Bearer ${rawKey}`), rawKey);
    assert.equal(extractApiKeyFromAuthorization(`bearer  ${rawKey} `), rawKey);
    assert.equal(extractApiKeyFromAuthorization(''), null);
  });
});
