import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findApiKey, validateStoredApiKey } from 'npm-package-nodejs-utils-lda';
import { MarketRepository } from '../src/data/marketRepository.js';
import { createAccountRecord } from '../src/services/accountCreationService.js';
import { formatBearerApiKey } from '../src/services/apiKeyService.js';
import { hashApiKey } from '../src/services/authenticationService.js';
import { migrateMissingApiKeys } from '../src/services/apiKeyMigrationService.js';

describe('Migração de chaves de API ausentes no apiKeyStore', () => {
  let tempDir;
  let previousKeyStorePath;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-key-migration-'));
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

  test('dry-run identifica contas pendentes sem alterar persistência nem key store', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-key-mig-dry-'));
    try {
      const repository = new MarketRepository(dataDir);
      const accountsMap = new Map();
      const { account: registered, apiKey: registeredKey } = createAccountRecord(accountsMap, {
        username: 'already_registered_dry',
      });
      await repository.createAccount(registered);

      const oldHash = hashApiKey('legacy_unregistered_key_1234567890_abcdefghijklmnop');
      const legacy = await repository.createAccount({
        accountId: 'legacy-dry-1',
        username: 'legacy_dry_user',
        keyHash: oldHash,
        balance: 500,
      });

      const report = await migrateMissingApiKeys({ repository, dryRun: true });
      assert.equal(report.dryRun, true);
      assert.equal(report.totalAccounts, 2);
      assert.equal(report.alreadyRegisteredCount, 1);
      assert.equal(report.missingCount, 1);
      assert.equal(report.migratedCount, 0);
      assert.equal(report.pending[0].accountId, legacy.accountId);

      // Nada foi alterado
      const storedLegacy = await repository.getAccount(legacy.accountId);
      assert.equal(storedLegacy.keyHash, oldHash);
      assert.equal(validateStoredApiKey(formatBearerApiKey(registeredKey)).valid, true);
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });

  test('migra contas antigas, preserva contas existentes e é idempotente', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-key-mig-apply-'));
    try {
      const repository = new MarketRepository(dataDir);
      const accountsMap = new Map();
      const { account: okAcc, apiKey: okKey } = createAccountRecord(accountsMap, {
        username: 'already_ok_user',
      });
      await repository.createAccount(okAcc);

      const oldUserHash = hashApiKey('legacy_user_key_1234567890_abcdefghijklmnopqrstuv');
      await repository.createAccount({
        accountId: 'legacy-user-1',
        username: 'legacy_trader',
        keyHash: oldUserHash,
        balance: 1200,
      });

      const oldAdminHash = hashApiKey('legacy_admin_key_1234567890_abcdefghijklmnopqrstu');
      await repository.createAccount({
        accountId: 'legacy-admin-1',
        username: 'legacy_admin',
        keyHash: oldAdminHash,
        balance: 1000,
      });
      await repository.updateAccount('legacy-admin-1', { isAdmin: true });

      const first = await migrateMissingApiKeys({ repository, dryRun: false });
      assert.equal(first.totalAccounts, 3);
      assert.equal(first.alreadyRegisteredCount, 1);
      assert.equal(first.missingCount, 2);
      assert.equal(first.migratedCount, 2);
      assert.equal(first.failedCount, 0);

      // Conta já cadastrada permanece intacta
      assert.equal(validateStoredApiKey(formatBearerApiKey(okKey)).valid, true);
      const okStored = await repository.getAccount(okAcc.accountId);
      assert.equal(okStored.keyHash, okAcc.keyHash);

      // Novas chaves foram registradas e keyHash atualizado
      const userMig = first.migrated.find((m) => m.accountId === 'legacy-user-1');
      assert.ok(userMig);
      const userEntry = findApiKey(formatBearerApiKey(userMig.apiKey));
      assert.ok(userEntry);
      assert.deepEqual(userEntry.allowedRoutes, ['/api/account/*', '/api/orders/*']);
      assert.equal((await repository.getAccount('legacy-user-1')).keyHash, hashApiKey(userMig.apiKey));
      assert.equal((await repository.getAccount('legacy-user-1')).balance, 1200);

      const adminMig = first.migrated.find((m) => m.accountId === 'legacy-admin-1');
      assert.ok(adminMig);
      const adminEntry = findApiKey(formatBearerApiKey(adminMig.apiKey));
      assert.ok(adminEntry);
      assert.equal(adminEntry.allowedRoutes, null);
      assert.equal((await repository.getAccount('legacy-admin-1')).keyHash, hashApiKey(adminMig.apiKey));

      // Segunda execução é idempotente
      const second = await migrateMissingApiKeys({ repository, dryRun: false });
      assert.equal(second.alreadyRegisteredCount, 3);
      assert.equal(second.missingCount, 0);
      assert.equal(second.migratedCount, 0);
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });

  test('reverte registro no apiKeyStore quando persistência falha', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'market-key-mig-rollback-'));
    try {
      const repository = new MarketRepository(dataDir);
      const originalHash = hashApiKey('legacy_rollback_key_1234567890_abcdefghijklmnop');
      await repository.createAccount({
        accountId: 'legacy-rollback-1',
        username: 'legacy_rollback_user',
        keyHash: originalHash,
        balance: 300,
      });

      const failingRepo = {
        getAccounts: () => repository.getAccounts(),
        updateAccount: async () => {
          throw new Error('Falha simulada de disco');
        },
      };

      const report = await migrateMissingApiKeys({ repository: failingRepo, dryRun: false });
      assert.equal(report.missingCount, 1);
      assert.equal(report.migratedCount, 0);
      assert.equal(report.failedCount, 1);
      assert.equal(report.failed[0].error, 'Falha simulada de disco');

      const stored = await repository.getAccount('legacy-rollback-1');
      assert.equal(stored.keyHash, originalHash);
    } finally {
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });
});
