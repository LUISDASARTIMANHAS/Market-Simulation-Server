import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MarketRepository } from '../src/data/marketRepository.js';
import { JsonStateStore } from '../src/services/stateStore.js';

const collectionNames = [
  'account',
  'asset',
  'category',
  'marketEvent',
  'marketHistory',
  'marketState',
  'order',
  'portifolio',
  'trade',
  'settings',
];

function matches(record, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    if (expected && typeof expected === 'object' && '$in' in expected) {
      return expected.$in.includes(record[field]);
    }
    if (expected && typeof expected === 'object' && '$lt' in expected) {
      return record[field] < expected.$lt;
    }
    return record[field] === expected;
  });
}

function createFakeDatabase(driver, initialData = {}) {
  const database = {};
  const tables = Object.fromEntries(collectionNames.map((name) => [
    name,
    structuredClone(initialData[name] || []),
  ]));

  for (const name of collectionNames) {
    const repository = {
      insertManyCalls: [],
      findFilters: [],
      updateCalls: [],
      queryCalls: [],
      failQuery: false,
      find: async (filter = {}) => {
        if (repository.failFind) throw new Error(`Injected ${name} read failure.`);
        repository.findFilters.push(structuredClone(filter));
        return structuredClone(tables[name].filter((record) => matches(record, filter)));
      },
      insertMany: async (records) => {
        repository.insertManyCalls.push(records.length);
        tables[name].push(...structuredClone(records));
      },
      deleteMany: async (filter = {}) => {
        tables[name] = tables[name].filter((record) => !matches(record, filter));
      },
      delete: async (filter = {}) => {
        const index = tables[name].findIndex((record) => matches(record, filter));
        if (index !== -1) tables[name].splice(index, 1);
      },
    };

    if (driver === 'postgres') {
      repository.query = async (query, params) => {
        repository.queryCalls.push({ query, params: structuredClone(params) });
        if (repository.failQuery) throw new Error('Injected database query failure.');
        const [historyRows, assetUpdates, pruneRows] = params.map((value) => JSON.parse(value));

        for (const history of historyRows) {
          const index = tables.marketHistory.findIndex((record) =>
            record.assetId === history.assetId && record.sequence === history.sequence
          );
          if (index === -1) tables.marketHistory.push(structuredClone(history));
          else tables.marketHistory[index] = structuredClone(history);
        }

        let updatedAssetCount = 0;
        for (const update of assetUpdates) {
          const asset = tables.asset.find((record) => record.assetId === update.assetId);
          if (!asset) continue;
          Object.assign(asset, structuredClone(update));
          updatedAssetCount += 1;
        }

        const pruneByAsset = new Map(pruneRows.map(({ assetId, sequence }) => [assetId, sequence]));
        const historyCountBeforePrune = tables.marketHistory.length;
        tables.marketHistory = tables.marketHistory.filter((record) =>
          !pruneByAsset.has(record.assetId)
          || record.sequence >= pruneByAsset.get(record.assetId)
        );
        const prunedCount = historyCountBeforePrune - tables.marketHistory.length;

        return {
          rows: [{
            history_count: historyRows.length,
            asset_count: updatedAssetCount,
            pruned_count: prunedCount,
          }],
        };
      };
      repository.update = async (filter, data) => {
        repository.updateCalls.push({
          filter: structuredClone(filter),
          data: structuredClone(data),
        });
        const index = tables[name].findIndex((record) => matches(record, filter));
        if (index === -1) return null;
        tables[name][index] = structuredClone({ ...tables[name][index], ...data });
        return structuredClone(tables[name][index]);
      };
      repository.upsert = async (data, keyFields) => {
        const index = tables[name].findIndex((record) =>
          keyFields.every((field) => record[field] === data[field])
        );
        if (index === -1) tables[name].push(structuredClone(data));
        else tables[name][index] = structuredClone({ ...tables[name][index], ...data });
      };
    } else {
      repository.update = async (filter, data) => {
        const index = tables[name].findIndex((record) => matches(record, filter));
        if (index === -1) tables[name].push(structuredClone({ ...filter, ...data }));
        else tables[name][index] = structuredClone({ ...tables[name][index], ...data });
      };
    }

    Object.defineProperty(repository, 'failFind', { writable: true, value: false });
    database[name] = repository;
  }

  return { database, tables };
}

const accountRecord = (accountId, username, balance = 12.5) => ({
  accountId,
  username,
  keyHash: 'a'.repeat(64),
  isAdmin: false,
  isSystemAdmin: false,
  balance,
  watchedAssetIds: ['SIM'],
  favoriteAssetIds: ['SIM'],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

async function withTemporaryRepository(callback) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'market-repository-db-'));
  try {
    await callback(dataDir);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

for (const driver of ['postgres', 'mongo']) {
  test(`${driver} remains authoritative over cache and imports missing cache records once`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const cachedAuthoritativeConflict = accountRecord('account-a', 'stale-cache');
      const cachedAdditionalAccount = accountRecord('account-b', 'cache-only');
      await writeFile(
        path.join(dataDir, 'accounts.json'),
        JSON.stringify([cachedAuthoritativeConflict, cachedAdditionalAccount]),
      );

      const authoritativeAccount = accountRecord('account-a', 'database-user', 50);
      const { database, tables } = createFakeDatabase(driver, {
        account: [authoritativeAccount],
      });
      const repository = new MarketRepository(dataDir);
      repository.configureDatabase(database, driver);

      const firstRead = await repository.getAccounts();
      assert.deepEqual(
        firstRead.map(({ accountId, username }) => ({ accountId, username })),
        [
          { accountId: 'account-a', username: 'database-user' },
          { accountId: 'account-b', username: 'cache-only' },
        ],
      );
      assert.equal(tables.account.length, 2);
      assert.deepEqual(database.account.insertManyCalls, [1]);

      tables.account[0].username = 'updated-in-database';
      const updatedRead = await repository.getAccounts();
      assert.equal(updatedRead[0].username, 'updated-in-database');

      const cache = JSON.parse(await readFile(path.join(dataDir, 'accounts.json'), 'utf8'));
      assert.equal(cache[0].username, 'updated-in-database');
    });
  });

  test(`${driver} writes records to the database before updating the JSON cache`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const { database, tables } = createFakeDatabase(driver);
      const repository = new MarketRepository(dataDir);
      repository.configureDatabase(database, driver);

      const newAccount = accountRecord('account-new', 'new-user');
      await repository.createAccount(newAccount);

      assert.equal(tables.account.length, 1);
      assert.equal(tables.account[0].accountId, newAccount.accountId);

      const cache = JSON.parse(await readFile(path.join(dataDir, 'accounts.json'), 'utf8'));
      assert.equal(cache[0].accountId, newAccount.accountId);
    });
  });

  test(`${driver} replaces one asset history without deleting other assets`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const { database, tables } = createFakeDatabase(driver, {
        marketHistory: [
          { assetId: 'SIM', sequence: 1, price: 100, updatedAt: '2026-01-01T00:00:00.000Z' },
          { assetId: 'BTC-USD', sequence: 5, price: 200, updatedAt: '2026-01-01T00:00:00.000Z' },
        ],
      });
      const repository = new MarketRepository(dataDir);
      repository.configureDatabase(database, driver);
      await repository.getMarketHistory('SIM', Infinity);
      database.marketHistory.findFilters.length = 0;

      await repository.saveAssetMarketHistory('SIM', [
        { sequence: 2, price: 101, updatedAt: '2026-01-02T00:00:00.000Z' },
      ]);

      assert.deepEqual(
        tables.marketHistory.map(({ assetId, sequence }) => ({ assetId, sequence })),
        [
          { assetId: 'BTC-USD', sequence: 5 },
          { assetId: 'SIM', sequence: 2 },
        ],
      );
      assert.deepEqual(database.marketHistory.findFilters, [{ assetId: 'SIM' }]);
    });
  });

  test(`${driver} updates an asset price without scanning the full asset table`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const { database, tables } = createFakeDatabase(driver, {
        asset: [{
          assetId: 'SIM',
          symbol: 'SIM',
          currentPrice: 100,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        }],
      });
      const repository = new MarketRepository(dataDir);
      repository.configureDatabase(database, driver);
      await repository.getAssets();
      database.asset.findFilters.length = 0;

      await repository.updateAssetPrice('SIM', 123, '2026-01-02T00:00:00.000Z');

      assert.deepEqual(
        database.asset.findFilters,
        driver === 'postgres' ? [] : [{ assetId: 'SIM' }],
      );
      if (driver === 'postgres') {
        assert.deepEqual(database.asset.updateCalls, [{
          filter: { assetId: 'SIM' },
          data: { currentPrice: 123, updatedAt: '2026-01-02T00:00:00.000Z' },
        }]);
      }
      assert.equal(tables.asset[0].currentPrice, 123);
      const cache = JSON.parse(await readFile(path.join(dataDir, 'assets.json'), 'utf8'));
      assert.equal(cache[0].currentPrice, 123);
    });

    test(`${driver} appends history ticks and prunes old rows in batches`, async () => {
      await withTemporaryRepository(async (dataDir) => {
        const initialHistory = Array.from({ length: 50 }, (_, index) => ({
          assetId: 'SIM',
          sequence: index + 1,
          price: 100 + index,
          updatedAt: '2026-01-01T00:00:00.000Z',
        }));
        const { database, tables } = createFakeDatabase(driver, {
          marketHistory: initialHistory,
        });
        const repository = new MarketRepository(dataDir);
        repository.configureDatabase(database, driver);
        await repository.getMarketHistory('SIM', 50);
        database.marketHistory.findFilters.length = 0;

        let history = initialHistory;
        for (let sequence = 51; sequence <= 100; sequence += 1) {
          history = [
            ...history.slice(1),
            {
              sequence,
              price: 100 + sequence,
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ];
          await repository.appendAssetMarketHistory('SIM', history);
        }

        assert.deepEqual(database.marketHistory.findFilters, []);
        assert.equal(tables.marketHistory.length, 50);
        assert.equal(Math.min(...tables.marketHistory.map(({ sequence }) => sequence)), 51);
        assert.equal(Math.max(...tables.marketHistory.map(({ sequence }) => sequence)), 100);
      });
    });
  });

  test(`${driver} shares cached asset reads between repository instances`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const { database } = createFakeDatabase(driver, {
        asset: [{
          assetId: 'SIM',
          symbol: 'SIM',
          currentPrice: 100,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        }],
      });
      const firstRepository = new MarketRepository(dataDir);
      const secondRepository = new MarketRepository(dataDir);
      firstRepository.configureDatabase(database, driver);
      secondRepository.configureDatabase(database, driver);

      await firstRepository.getAssets();
      database.asset.findFilters.length = 0;
      assert.equal((await secondRepository.getAssets())[0].currentPrice, 100);
      assert.deepEqual(database.asset.findFilters, []);

      await firstRepository.updateAssetPrice('SIM', 123, '2026-01-02T00:00:00.000Z');
      database.asset.findFilters.length = 0;
      assert.equal((await secondRepository.getAssets())[0].currentPrice, 123);
      assert.deepEqual(database.asset.findFilters, []);
    });
  });

  test(`${driver} serializes history changes across repository instances`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const { database, tables } = createFakeDatabase(driver, {
        marketHistory: [
          { assetId: 'SIM', sequence: 1, price: 100, updatedAt: '2026-01-01T00:00:00.000Z' },
          { assetId: 'BTC-USD', sequence: 5, price: 200, updatedAt: '2026-01-01T00:00:00.000Z' },
        ],
      });
      const firstRepository = new MarketRepository(dataDir);
      const secondRepository = new MarketRepository(dataDir);
      firstRepository.configureDatabase(database, driver);
      secondRepository.configureDatabase(database, driver);
      await firstRepository.getMarketHistory();
      await secondRepository.getMarketHistory();

      await Promise.all([
        firstRepository.saveAssetMarketHistory('SIM', [
          { sequence: 2, price: 101, updatedAt: '2026-01-02T00:00:00.000Z' },
        ]),
        secondRepository.saveAssetMarketHistory('BTC-USD', [
          { sequence: 6, price: 201, updatedAt: '2026-01-02T00:00:00.000Z' },
        ]),
      ]);

      assert.deepEqual(
        tables.marketHistory
          .map(({ assetId, sequence }) => ({ assetId, sequence }))
          .sort((left, right) => left.assetId.localeCompare(right.assetId)),
        [
          { assetId: 'BTC-USD', sequence: 6 },
          { assetId: 'SIM', sequence: 2 },
        ],
      );
    });
  });

  test(`${driver} imports large caches in bounded insert batches`, async () => {
    await withTemporaryRepository(async (dataDir) => {
      const cachedAccounts = Array.from({ length: 1201 }, (_, index) =>
        accountRecord(`bulk-${index}`, `bulk-user-${index}`)
      );
      await writeFile(path.join(dataDir, 'accounts.json'), JSON.stringify(cachedAccounts));
      const { database, tables } = createFakeDatabase(driver);
      const repository = new MarketRepository(dataDir);
      repository.configureDatabase(database, driver);

      const importedAccounts = await repository.getAccounts();

      assert.equal(importedAccounts.length, 1201);
      assert.equal(tables.account.length, 1201);
      assert.deepEqual(database.account.insertManyCalls, [500, 500, 201]);
    });
  });
}

test('database read failures are surfaced instead of falling back to JSON cache', async () => {
  await withTemporaryRepository(async (dataDir) => {
    await writeFile(
      path.join(dataDir, 'accounts.json'),
      JSON.stringify([accountRecord('cached-account', 'cache-user')]),
    );
    const { database } = createFakeDatabase('postgres');
    const repository = new MarketRepository(dataDir);
    repository.configureDatabase(database, 'postgres');

    await repository.getAccounts();
    database.account.failFind = true;

    await assert.rejects(repository.getAccounts(), /Injected account read failure/);
  });
});

test('database state snapshots preserve other assets and their price history', async () => {
  await withTemporaryRepository(async (dataDir) => {
    const updatedAt = '2026-01-01T00:00:00.000Z';
    const { database, tables } = createFakeDatabase('postgres', {
      asset: [
        { assetId: 'SIM', symbol: 'SIM', currentPrice: 100, createdAt: updatedAt, updatedAt },
        { assetId: 'BTC-USD', symbol: 'BTC-USD', currentPrice: 200, createdAt: updatedAt, updatedAt },
      ],
      marketHistory: [
        { assetId: 'SIM', sequence: 1, price: 100, updatedAt },
        { assetId: 'BTC-USD', sequence: 8, price: 200, updatedAt },
      ],
      marketState: [{
        assetId: 'BTC-USD',
        currentPrice: 200,
        sequence: 8,
        totalVolume: 0,
        buyVolume: 0,
        sellVolume: 0,
        syncRevision: 0,
        updatedAt,
      }],
    });
    const store = new JsonStateStore(path.join(dataDir, 'market-state.json'));
    store.repository.configureDatabase(database, 'postgres');
    store.state = {
      accounts: [],
      marketHistory: [{ sequence: 2, price: 101, updatedAt }],
      totalVolume: 0,
      buyVolume: 0,
      sellVolume: 0,
    };

    await store.save({});

    assert.ok(tables.asset.some((asset) => asset.assetId === 'BTC-USD'));
    assert.ok(tables.marketHistory.some((tick) => tick.assetId === 'BTC-USD' && tick.sequence === 8));
    assert.ok(tables.marketHistory.some((tick) => tick.assetId === 'SIM' && tick.sequence === 2));
    assert.ok(tables.marketState.some((state) => state.assetId === 'BTC-USD'));
  });
});

test('postgres batches ticker history, prices, and pruning in one query', async () => {
  await withTemporaryRepository(async (dataDir) => {
    const updatedAt = '2026-01-02T00:00:00.000Z';
    const initialHistory = Array.from({ length: 50 }, (_, index) => ({
      assetId: 'SIM',
      sequence: index + 1,
      price: 100 + index,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    const altInitialHistory = {
      assetId: 'ALT',
      sequence: 1,
      price: 250,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { database, tables } = createFakeDatabase('postgres', {
      asset: [
        {
          assetId: 'SIM',
          symbol: 'SIM',
          currentPrice: 100,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          assetId: 'ALT',
          symbol: 'ALT',
          currentPrice: 250,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      marketHistory: [...initialHistory, altInitialHistory],
    });
    const repository = new MarketRepository(dataDir);
    repository.configureDatabase(database, 'postgres');
    await repository.getAssets();
    await repository.getMarketHistory('SIM', 50);

    const latestHistory = Array.from({ length: 50 }, (_, index) => ({
      assetId: 'SIM',
      sequence: index + 51,
      price: 151 + index,
      updatedAt,
    }));
    const altTick = {
      assetId: 'ALT',
      sequence: 2,
      price: 275.567,
      updatedAt,
    };
    await Promise.all([
      ...latestHistory.map((tick) =>
        repository.persistMarketTick('SIM', tick, latestHistory)
      ),
      repository.persistMarketTick('ALT', altTick, [altInitialHistory, altTick]),
    ]);

    assert.equal(database.asset.queryCalls.length, 1);
    assert.equal(database.asset.queryCalls[0].params.length, 3);
    assert.match(database.asset.queryCalls[0].query, /ON CONFLICT \("assetId", "sequence"\)/);
    assert.equal(tables.asset.find(({ assetId }) => assetId === 'SIM').currentPrice, 200);
    assert.equal(tables.asset.find(({ assetId }) => assetId === 'ALT').currentPrice, 275.57);
    const simHistory = tables.marketHistory.filter(({ assetId }) => assetId === 'SIM');
    assert.equal(simHistory.length, 50);
    assert.equal(Math.min(...simHistory.map(({ sequence }) => sequence)), 51);
    assert.equal(Math.max(...simHistory.map(({ sequence }) => sequence)), 100);
    assert.ok(tables.marketHistory.some(({ assetId, sequence }) =>
      assetId === 'ALT' && sequence === 2
    ));

    const cachedAssets = JSON.parse(await readFile(path.join(dataDir, 'assets.json'), 'utf8'));
    const cachedHistory = JSON.parse(
      await readFile(path.join(dataDir, 'market-history.json'), 'utf8'),
    );
    assert.equal(cachedAssets.find(({ assetId }) => assetId === 'SIM').currentPrice, 200);
    assert.equal(cachedAssets.find(({ assetId }) => assetId === 'ALT').currentPrice, 275.57);
    const cachedSimHistory = cachedHistory.filter(({ assetId }) => assetId === 'SIM');
    assert.equal(cachedSimHistory.length, 50);
    assert.equal(Math.min(...cachedSimHistory.map(({ sequence }) => sequence)), 51);
  });
});

test('postgres ticker batch failures are surfaced without changing the JSON cache', async () => {
  await withTemporaryRepository(async (dataDir) => {
    const updatedAt = '2026-01-02T00:00:00.000Z';
    const { database, tables } = createFakeDatabase('postgres', {
      asset: [{
        assetId: 'SIM',
        symbol: 'SIM',
        currentPrice: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }],
    });
    const repository = new MarketRepository(dataDir);
    repository.configureDatabase(database, 'postgres');
    await repository.getAssets();
    database.asset.failQuery = true;

    await assert.rejects(
      repository.persistMarketTick('SIM', {
        assetId: 'SIM',
        sequence: 1,
        price: 123,
        updatedAt,
      }, [{
        assetId: 'SIM',
        sequence: 1,
        price: 123,
        updatedAt,
      }]),
      /Injected database query failure/,
    );

    assert.equal(tables.asset[0].currentPrice, 100);
    const cachedAssets = JSON.parse(await readFile(path.join(dataDir, 'assets.json'), 'utf8'));
    assert.equal(cachedAssets[0].currentPrice, 100);
  });
});

test('mongo ticker updates retain the existing repository write flow', async () => {
  await withTemporaryRepository(async (dataDir) => {
    const updatedAt = '2026-01-02T00:00:00.000Z';
    const { database, tables } = createFakeDatabase('mongo', {
      asset: [{
        assetId: 'SIM',
        symbol: 'SIM',
        currentPrice: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }],
    });
    const repository = new MarketRepository(dataDir);
    repository.configureDatabase(database, 'mongo');
    await repository.getAssets();
    await repository.persistMarketTick('SIM', {
      assetId: 'SIM',
      sequence: 1,
      price: 123.456,
      updatedAt,
    }, [{
      assetId: 'SIM',
      sequence: 1,
      price: 123.456,
      updatedAt,
    }]);

    assert.equal(tables.asset[0].currentPrice, 123.46);
    assert.deepEqual(tables.marketHistory.map(({ assetId, sequence, price }) => ({
      assetId,
      sequence,
      price,
    })), [{ assetId: 'SIM', sequence: 1, price: 123.46 }]);
  });
});

test('MARKET_DATA_DIR selects the JSON cache directory independently of the legacy state file', () => {
  const previousDataDir = process.env.MARKET_DATA_DIR;
  const configuredDataDir = path.join(os.tmpdir(), 'market-cache-override');
  try {
    process.env.MARKET_DATA_DIR = configuredDataDir;
    const store = new JsonStateStore(path.join(os.tmpdir(), 'legacy-state', 'market-state.json'));
    assert.equal(store.repository.dataDir, path.resolve(configuredDataDir));
  } finally {
    if (previousDataDir === undefined) delete process.env.MARKET_DATA_DIR;
    else process.env.MARKET_DATA_DIR = previousDataDir;
  }
});

test('state snapshots preserve imported orders instead of rebuilding them from trades', async () => {
  await withTemporaryRepository(async (dataDir) => {
    const updatedAt = '2026-01-01T00:00:00.000Z';
    const account = accountRecord('account-1', 'user-1');
    const existingOrder = {
      orderId: 'order-1',
      accountId: account.accountId,
      assetId: 'SIM',
      side: 'SELL',
      quantity: 1,
      price: 10,
      limitPrice: null,
      total: 10,
      impactPercent: 0,
      status: 'CANCELLED',
      createdAt: updatedAt,
      updatedAt,
    };
    const { database, tables } = createFakeDatabase('postgres', {
      account: [account],
      asset: [{ assetId: 'SIM', symbol: 'SIM', currentPrice: 100, createdAt: updatedAt, updatedAt }],
      order: [existingOrder],
    });
    const store = new JsonStateStore(path.join(dataDir, 'market-state.json'));
    store.repository.configureDatabase(database, 'postgres');
    store.state = {
      accounts: [{
        ...account,
        assetBalance: 0,
        averagePrice: 0,
        positions: [],
        positionsByAsset: {},
        history: [],
      }],
      marketHistory: [{ sequence: 1, price: 100, updatedAt }],
      recentTrades: [],
      totalVolume: 0,
      buyVolume: 0,
      sellVolume: 0,
    };

    await store.save({});

    assert.equal(tables.order.length, 1);
    assert.equal(tables.order[0].status, 'CANCELLED');
  });
});
