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
import { MarketRepository } from '../src/data/marketRepository.js';
import { JsonStateStore } from '../src/services/stateStore.js';
import { MarketSimulator } from '../src/services/marketSimulator.js';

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

  test('ensureAdministrator cria o admin uma vez, registra no apiKeyStore e não recria ao reiniciar', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-admin-keystore-'));
    try {
      const repository = new MarketRepository(dataDir);
      const stateStore = new JsonStateStore(path.join(dataDir, 'market-state.json'));
      const initialTick = { assetId: 'SIM', sequence: 0, price: 100, updatedAt: '2026-01-01T00:00:00.000Z' };
      await repository.replaceFullSnapshot({
        accounts: [],
        assets: [{ assetId: 'SIM', symbol: 'SIM', name: 'Ativo Simulado', currentPrice: 100, updatedAt: initialTick.updatedAt }],
        portfolios: [], orders: [], trades: [], marketHistory: [initialTick], marketEvents: [],
        marketState: { assetId: 'SIM', currentPrice: 100, sequence: 0, totalVolume: 0, buyVolume: 0, sellVolume: 0, latestMarketEvent: null, nextMarketEventAt: null, updatedAt: initialTick.updatedAt },
      });

      const simulator = new MarketSimulator(stateStore);
      simulator.initialize(await stateStore.load());

      // 1) Primeira inicialização cria a conta e registra a chave no apiKeyStore.
      const first = await simulator.ensureAdministrator();
      assert.equal(first.created, true);
      assert.ok(first.apiKey);

      const stored = findApiKey(formatBearerApiKey(first.apiKey));
      assert.ok(stored);
      assert.equal(stored.userId, first.accountId);
      assert.equal(stored.label, 'account:system_admin');
      assert.equal(stored.allowedRoutes, null);
      assert.deepEqual(stored.metadata, { username: 'system_admin', isAdmin: true });
      assert.equal(validateStoredApiKey(formatBearerApiKey(first.apiKey)).valid, true);

      // 2) Reinicialização sem token reaproveita o mesmo admin e mantém a chave válida.
      const restarted = new MarketSimulator(stateStore);
      restarted.initialize(await stateStore.load());
      const second = await restarted.ensureAdministrator();
      assert.equal(second.created, false);
      assert.equal(second.accountId, first.accountId);
      assert.equal(second.apiKey, null);
      assert.equal(restarted.accounts.size, 1);
      assert.equal(restarted.authenticateApiKey(first.apiKey), first.accountId);
      assert.equal(validateStoredApiKey(formatBearerApiKey(first.apiKey)).valid, true);

      // 3) Fornecer um novo token válido atualiza o admin existente sem criar duplicata.
      const customToken = 'custom_admin_token_1234567890_abcdefghijklmnopqrstuvwxyz';
      const third = await restarted.ensureAdministrator(customToken);
      assert.equal(third.created, false);
      assert.equal(third.accountId, first.accountId);
      assert.equal(third.apiKey, customToken);
      assert.equal(restarted.accounts.size, 1);
      assert.equal(validateStoredApiKey(formatBearerApiKey(first.apiKey)).valid, false);
      assert.equal(validateStoredApiKey(formatBearerApiKey(customToken)).valid, true);

      // 4) Reiniciar novamente com o mesmo token não recria nem rotaciona.
      const fourth = await restarted.ensureAdministrator(customToken);
      assert.equal(fourth.created, false);
      assert.equal(fourth.accountId, first.accountId);
      assert.equal(fourth.apiKey, null);
      assert.equal(restarted.accounts.size, 1);
      assert.equal(validateStoredApiKey(formatBearerApiKey(customToken)).valid, true);
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });
});
