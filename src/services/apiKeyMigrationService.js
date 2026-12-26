import { getUserApiKeys } from 'npm-package-nodejs-utils-lda';
import {
  restoreAccountApiKey,
  rotateAccountApiKey,
} from './apiKeyService.js';
import { logger } from '../utils/logger.js';

/**
 * Verifica se uma conta possui ao menos uma chave ativa registrada no apiKeyStore.
 * @param {string} accountId
 * @returns {boolean}
 */
export function hasActiveRegisteredApiKey(accountId) {
  if (!accountId) return false;
  const entries = getUserApiKeys(accountId);
  return Array.isArray(entries) && entries.some((entry) => entry && entry.active !== false);
}

/**
 * Identifica contas que não possuem chave ativa cadastrada no apiKeyStore.
 * @param {Array<object>} accounts
 * @returns {Array<object>}
 */
export function findAccountsWithoutRegisteredKeys(accounts) {
  if (!Array.isArray(accounts)) return [];
  return accounts.filter((account) =>
    account
    && typeof account.accountId === 'string'
    && !hasActiveRegisteredApiKey(account.accountId)
  );
}

/**
 * Migra contas antigas cujas chaves de API não estão registradas no apiKeyStore.
 *
 * Como o sistema persiste apenas o hash SHA-256 (`keyHash`), não é possível
 * recuperar a chave original em texto puro. Para cada conta sem chave ativa
 * no `apiKeyStore`, esta rotina gera e registra uma nova chave e atualiza o
 * `keyHash` na persistência (com rollback automático em caso de erro).
 *
 * Nunca registra chaves em texto puro nem hashes no logger.
 *
 * @param {object} options
 * @param {import('../data/marketRepository.js').MarketRepository} options.repository
 * @param {boolean} [options.dryRun=false]
 * @param {string | null} [options.adminToken=null]
 * @param {boolean} [options.skipSystemAdmin=false]
 * @returns {Promise<object>}
 */
export async function migrateMissingApiKeys({
  repository,
  dryRun = false,
  adminToken = null,
  skipSystemAdmin = false,
} = {}) {
  if (!repository || typeof repository.getAccounts !== 'function' || typeof repository.updateAccount !== 'function') {
    throw new Error('Repositório inválido para migração de chaves.');
  }

  const suppliedAdminToken =
    typeof adminToken === 'string' && adminToken.length >= 40 ? adminToken : null;

  const accounts = await repository.getAccounts();
  const missingAccounts = findAccountsWithoutRegisteredKeys(accounts);
  const alreadyRegisteredCount = accounts.length - missingAccounts.length;

  const report = {
    dryRun: Boolean(dryRun),
    totalAccounts: accounts.length,
    alreadyRegisteredCount,
    missingCount: missingAccounts.length,
    migratedCount: 0,
    failedCount: 0,
    migrated: [],
    skipped: [],
    failed: [],
  };

  if (dryRun) {
    report.pending = missingAccounts.map((account) => ({
      accountId: account.accountId,
      username: account.username,
      isAdmin: account.isAdmin === true,
      isSystemAdmin: account.isSystemAdmin === true,
    }));
    return report;
  }

  for (const storedAccount of missingAccounts) {
    if (skipSystemAdmin && storedAccount.isSystemAdmin === true) {
      report.skipped.push({
        accountId: storedAccount.accountId,
        username: storedAccount.username,
        reason: 'system_admin_skipped',
      });
      continue;
    }

    const accountCopy = { ...storedAccount };
    const providedKey =
      accountCopy.isSystemAdmin === true && suppliedAdminToken
        ? suppliedAdminToken
        : null;

    let rotation;
    try {
      rotation = rotateAccountApiKey(accountCopy, providedKey);
      await repository.updateAccount(accountCopy.accountId, {
        keyHash: accountCopy.keyHash,
      });

      report.migrated.push({
        accountId: accountCopy.accountId,
        username: accountCopy.username,
        isAdmin: accountCopy.isAdmin === true,
        isSystemAdmin: accountCopy.isSystemAdmin === true,
        apiKey: rotation.apiKey,
      });
      report.migratedCount += 1;

      logger.info('account.api_key_migrated', {
        accountId: accountCopy.accountId,
        isAdmin: accountCopy.isAdmin === true,
      });
    } catch (error) {
      if (rotation) {
        restoreAccountApiKey(accountCopy, rotation.previousHash, {
          newApiKey: rotation.apiKey,
          previousActiveKeyIds: rotation.previousActiveKeyIds,
        });
      }

      report.failed.push({
        accountId: storedAccount.accountId,
        username: storedAccount.username,
        error: error.message,
      });
      report.failedCount += 1;

      logger.error('account.api_key_migration_failed', {
        accountId: storedAccount.accountId,
        message: error.message,
      });
    }
  }

  return report;
}
