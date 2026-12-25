import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { MarketRepository } from '../src/data/marketRepository.js';
import { JsonStateStore } from '../src/services/stateStore.js';
import { MarketSimulator } from '../src/services/marketSimulator.js';

test('restauração substitui todas as coleções e remove atividade posterior ao backup', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'market-backup-'));
  const previousKeyStorePath = process.env.KEY_STORE_PATH;
  process.env.KEY_STORE_PATH = path.join(dataDir, 'key.bin');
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
    const personalAdmin = await simulator.createAccount({ username: 'personal_admin' });
    simulator.accounts.get(personalAdmin.account.accountId).isAdmin = true;
    await simulator.persist();
    const admin = await simulator.ensureAdministrator();
    assert.ok(admin.apiKey);
    assert.equal(admin.created, true);
    assert.notEqual(admin.accountId, personalAdmin.account.accountId, 'O admin de sistema não deve reutilizar uma conta admin pessoal');
    assert.equal(simulator.authenticateApiKey(admin.apiKey), admin.accountId);
    assert.equal(simulator.isAdministrator(admin.accountId), true);
    assert.equal(simulator.accounts.get(admin.accountId).isSystemAdmin, true);
    const persistedAdmin = (await repository.getAccounts()).find((account) => account.accountId === admin.accountId);
    assert.notEqual(persistedAdmin.keyHash, admin.apiKey, 'O token administrativo não pode ser salvo em texto puro');
    const existingAdmin = await simulator.ensureAdministrator();
    assert.equal(existingAdmin.accountId, admin.accountId, 'O admin de sistema não deve ser recriado na reinicialização');
    assert.equal(existingAdmin.created, false);
    assert.equal(existingAdmin.apiKey, null, 'A chave existente não deve ser regenerada na reinicialização');
    assert.equal(simulator.authenticateApiKey(admin.apiKey), admin.accountId, 'O token anterior deve permanecer válido');
    const preserved = await simulator.createAccount({ username: 'preserved_user' });
    const backup = await simulator.getBackupSnapshot();

    const later = await simulator.createAccount({ username: 'later_user' });
    await simulator.placeOrder(later.account.accountId, { side: 'BUY', quoteAmount: 100 });
    assert.ok((await repository.getTrades()).length > backup.trades.length);

    await simulator.restoreFromBackup(backup);

    assert.ok(simulator.getAccount(preserved.account.accountId));
    assert.equal(simulator.getAccount(later.account.accountId), null);
    assert.deepEqual(await repository.getTrades(), backup.trades);
    assert.deepEqual(await repository.getOrders(), backup.orders);
    assert.deepEqual(await repository.getMarketEvents(Infinity), backup.marketEvents);
    assert.deepEqual(await repository.getAccounts(), backup.accounts);
  } finally {
    if (previousKeyStorePath === undefined) delete process.env.KEY_STORE_PATH;
    else process.env.KEY_STORE_PATH = previousKeyStorePath;
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Sincronizações de sincronização aumenta no master e permanece estável no node', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'market-sync-revision-'));
  const previousRole = process.env.MARKET_SYNC_ROLE;
  try {
    const stateStore = new JsonStateStore(path.join(dataDir, 'market-state.json'));
    process.env.MARKET_SYNC_ROLE = 'master';
    await stateStore.save({ accounts: [], marketHistory: [] });
    assert.equal((await stateStore.load()).syncRevision, 1);

    process.env.MARKET_SYNC_ROLE = 'node';
    await stateStore.save({});
    assert.equal((await stateStore.load()).syncRevision, 1);
  } finally {
    if (previousRole === undefined) delete process.env.MARKET_SYNC_ROLE;
    else process.env.MARKET_SYNC_ROLE = previousRole;
    await rm(dataDir, { recursive: true, force: true });
  }
});
