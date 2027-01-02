import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from './atomicJsonStore.js';
import { roundMoney, roundAsset } from '../utils/money.js';
import { logger } from '../utils/logger.js';
import { DEFAULT_TICKERS } from '../config/defaultTickers.js';
import { inferTickerMetadata } from '../utils/tickerClassifier.js';
import { account } from '../../domain/account.js';
import { asset } from '../../domain/asset.js';
import { category } from '../../domain/category.js';
import { event as MarketEvent } from '../../domain/marketEvent.js';
import { history as MarketHistory } from '../../domain/marketHistory.js';
import { marketState as DomainMarketState } from '../../domain/marketState.js';
import { order } from '../../domain/order.js';
import { portifolio } from '../../domain/portifolio.js';
import { position } from '../../domain/positions.js';
import { trade } from '../../domain/trade.js';

const DATA_DIRECTORY = process.env.MARKET_DATA_DIR
  ? path.resolve(process.env.MARKET_DATA_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');

const toDomainRecords = (Model, records) =>
  records.map((record) => new Model(record));

const toPortfolioRecords = (records) =>
  records.map((record) => new portifolio({
    ...record,
    positions: Array.isArray(record.positions)
      ? toDomainRecords(position, record.positions)
      : [],
  }));

const domainCollections = {
  categories: (records) => toDomainRecords(category, records),
  accounts: (records) => toDomainRecords(account, records),
  assets: (records) => toDomainRecords(asset, records),
  portfolios: toPortfolioRecords,
  orders: (records) => toDomainRecords(order, records),
  trades: (records) => toDomainRecords(trade, records),
  marketHistory: (records) => toDomainRecords(MarketHistory, records),
  marketEvents: (records) => toDomainRecords(MarketEvent, records),
  marketState: (record) => new DomainMarketState(record),
};

export const DEFAULT_ASSET_ID = 'SIM';
export const DEFAULT_ASSET_SYMBOL = 'SIM';
export const DEFAULT_ASSET_NAME = 'Ativo Simulado';

export const DEFAULT_ASSET_CATEGORY_SLUG = 'stocks';

export const DEFAULT_CATEGORIES = [
  { categoryId: 'cat-petroleo', name: 'Petróleo', description: 'Petróleo cru, óleo e derivados', slug: 'petroleo', active: true },
  { categoryId: 'cat-recursos-basicos', name: 'Recursos Básicos', description: 'Energia, água e recursos essenciais', slug: 'recursos-basicos', active: true },
  { categoryId: 'cat-blitz', name: 'Blitz', description: 'Categoria de instrumentos Blitz', slug: 'blitz', active: true },
  { categoryId: 'cat-binary', name: 'Binary', description: 'Instrumentos binários', slug: 'binary', active: true },
  { categoryId: 'cat-digital', name: 'Digital', description: 'Ativos e instrumentos digitais', slug: 'digital', active: true },
  { categoryId: 'cat-forex', name: 'Forex', description: 'Pares de moedas internacionais', slug: 'forex', active: true },
  { categoryId: 'cat-stocks', name: 'Stocks', description: 'Ações de empresas', slug: 'stocks', active: true },
  { categoryId: 'cat-crypto', name: 'Crypto', description: 'Criptomoedas', slug: 'crypto', active: true },
  { categoryId: 'cat-commodities', name: 'Commodities', description: 'Matérias-primas e produtos negociáveis', slug: 'commodities', active: true },
  { categoryId: 'cat-indices', name: 'Indices', description: 'Índices de mercado', slug: 'indices', active: true },
  { categoryId: 'cat-etfs', name: 'ETFs', description: 'Fundos negociados em bolsa', slug: 'etfs', active: true },
];

/**
 * Validadores de integridade para coleções.
 */
const validators = {
  categories(list) {
    if (!Array.isArray(list)) return false;
    const slugs = new Set();
    return list.every((item) => {
      if (typeof item?.categoryId !== 'string'
        || typeof item?.name !== 'string'
        || typeof item?.slug !== 'string'
        || typeof item?.active !== 'boolean'
        || slugs.has(item.slug)) {
        return false;
      }
      slugs.add(item.slug);
      return true;
    });
  },
  accounts(list) {
    if (!Array.isArray(list)) return false;
    return list.every((acc) =>
      typeof acc?.accountId === 'string'
      && typeof acc?.username === 'string'
      && typeof acc?.keyHash === 'string'
      && /^[a-f0-9]{64}$/.test(acc.keyHash)
      && Number.isFinite(acc?.balance)
      && acc.balance >= 0
    );
  },
  assets(list) {
    if (!Array.isArray(list)) return false;
    return list.every((item) =>
      typeof item?.assetId === 'string'
      && typeof item?.symbol === 'string'
      && Number.isFinite(item?.currentPrice)
      && item.currentPrice > 0
    );
  },
  portfolios(list) {
    if (!Array.isArray(list)) return false;
    return list.every((pos) =>
      typeof pos?.accountId === 'string'
      && typeof pos?.assetId === 'string'
      && Number.isFinite(pos?.quantity)
      && pos.quantity >= 0
    );
  },
  orders(list) {
    if (!Array.isArray(list)) return false;
    return list.every((ord) =>
      typeof ord?.orderId === 'string'
      && typeof ord?.accountId === 'string'
      && (ord?.side === 'BUY' || ord?.side === 'SELL')
      && Number.isFinite(ord?.quantity)
      && ord.quantity > 0
    );
  },
  trades(list) {
    if (!Array.isArray(list)) return false;
    return list.every((tr) =>
      typeof tr?.tradeId === 'string'
      && typeof tr?.accountId === 'string'
      && (tr?.side === 'BUY' || tr?.side === 'SELL')
      && Number.isFinite(tr?.quantity)
      && tr.quantity > 0
      && Number.isFinite(tr?.price)
      && tr.price > 0
      && Number.isFinite(tr?.total)
      && tr.total >= 0
    );
  },
  marketHistory(list) {
    if (!Array.isArray(list)) return false;
    return list.every((tick) =>
      Number.isInteger(tick?.sequence)
      && Number.isFinite(tick?.price)
      && tick.price > 0
      && typeof tick?.updatedAt === 'string'
    );
  },
  marketEvents(list) {
    if (!Array.isArray(list)) return false;
    return list.every((ev) =>
      typeof ev?.category === 'string'
      && typeof ev?.title === 'string'
      && Number.isFinite(ev?.impactPercent)
    );
  },
  marketState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    return Number.isFinite(state.currentPrice)
      && state.currentPrice > 0
      && Number.isInteger(state.sequence)
      && Number.isFinite(state.totalVolume)
      && Number.isFinite(state.buyVolume)
      && Number.isFinite(state.sellVolume);
  },
};

/**
 * Camada Central de Acesso aos Dados do Mercado (Repositório).
 * Abstrai operações nos arquivos JSON e prepara interface compatível com MongoDB.
 */
const DATABASE_COLLECTIONS = {
  categories: { repository: 'category', keyFields: ['categoryId'], idColumn: 'cod_category' },
  accounts: { repository: 'account', keyFields: ['accountId'], idColumn: 'cod_account' },
  assets: { repository: 'asset', keyFields: ['assetId'], idColumn: 'cod_asset' },
  portfolios: { repository: 'portifolio', keyFields: ['accountId', 'assetId'], idColumn: 'cod_portifolio' },
  orders: { repository: 'order', keyFields: ['orderId'], idColumn: 'cod_order' },
  trades: { repository: 'trade', keyFields: ['tradeId'], idColumn: 'cod_trade' },
  marketHistory: { repository: 'marketHistory', keyFields: ['assetId', 'sequence'], idColumn: 'cod_marketHistory' },
  marketEvents: { repository: 'marketEvent', keyFields: ['eventId'], idColumn: 'cod_marketEvent' },
  marketState: { repository: 'marketState', keyFields: ['assetId'], idColumn: 'cod_marketState' },
};

const DATABASE_CACHE_MARKER = 'market-simulation-json-cache-imported-v1';
const DATABASE_IMPORT_BATCH_SIZE = 500;
const DATABASE_ASSET_CACHE_TTL_MS = 5000;
const DATABASE_HISTORY_PRUNE_INTERVAL = 50;
const DATABASE_TICKER_BATCH_DELAY_MS = 50;
const DATABASE_TICKER_BATCH_SIZE = 500;
const databaseCollectionWriteQueues = new WeakMap();
const databaseAssetReadCaches = new WeakMap();

function getDatabaseCollectionWriteQueues(database) {
  let queues = databaseCollectionWriteQueues.get(database);
  if (!queues) {
    queues = new Map();
    databaseCollectionWriteQueues.set(database, queues);
  }
  return queues;
}

function getDatabaseAssetReadCache(database, dataDir) {
  let caches = databaseAssetReadCaches.get(database);
  if (!caches) {
    caches = new Map();
    databaseAssetReadCaches.set(database, caches);
  }

  const cacheKey = path.resolve(dataDir);
  if (!caches.has(cacheKey)) {
    caches.set(cacheKey, { records: null, refreshedAt: 0 });
  }
  return caches.get(cacheKey);
}

const toPlainRecord = (record) => JSON.parse(JSON.stringify(record));
const stableStringify = (value) => JSON.stringify(value, (_key, item) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
});

function databaseRecordKey(collectionName, record) {
  const { keyFields } = DATABASE_COLLECTIONS[collectionName];
  return keyFields.map((field) => {
    if (record[field] === undefined || record[field] === null) {
      throw new Error(`Registro de ${collectionName} sem chave ${field}.`);
    }
    return `${field}:${record[field]}`;
  }).join('\u0000');
}

function databaseRecordFilter(collectionName, record) {
  return Object.fromEntries(
    DATABASE_COLLECTIONS[collectionName].keyFields.map((field) => [field, record[field]]),
  );
}

function normalizeDatabaseRecord(collectionName, record) {
  const normalized = { ...record };
  const { idColumn } = DATABASE_COLLECTIONS[collectionName];

  delete normalized._id;
  delete normalized[idColumn];

  const dateFields = {
    categories: ['createdAt', 'updatedAt'],
    accounts: ['createdAt', 'updatedAt'],
    assets: ['createdAt', 'updatedAt'],
    portfolios: ['createdAt', 'updatedAt'],
    orders: ['timestamp', 'executedAt', 'createdAt', 'updatedAt'],
    trades: ['createdAt', 'updatedAt'],
    marketHistory: ['updatedAt'],
    marketEvents: ['occurredAt'],
    marketState: ['nextMarketEventAt', 'updatedAt'],
  }[collectionName];

  for (const field of dateFields) {
    if (normalized[field] instanceof Date) {
      normalized[field] = normalized[field].toISOString();
    }
  }

  if (collectionName === 'marketHistory' || collectionName === 'marketState') {
    normalized.sequence = Number(normalized.sequence);
  }
  if (collectionName === 'marketState') {
    normalized.syncRevision = Number(normalized.syncRevision);
    if (normalized.latestMarketEvent?.occurredAt instanceof Date) {
      normalized.latestMarketEvent = {
        ...normalized.latestMarketEvent,
        occurredAt: normalized.latestMarketEvent.occurredAt.toISOString(),
      };
    }
  }

  return normalized;
}

export class MarketRepository {
  /**
   * @param {string} dataDir
   */
  constructor(dataDir = DATA_DIRECTORY) {
    this.dataDir = dataDir;
    this.database = null;
    this.databaseDriver = null;
    this.databaseInitialization = null;
    this.databaseAssetReadCache = null;
    this.marketHistoryWriteCounts = new Map();
    this.pendingMarketTicks = [];
    this.marketTickFlushTimer = null;
    this.marketTickFlushPromise = null;
    this.collectionWriteQueues = new Map();
    this.paths = {
      categories: path.join(dataDir, 'categories.json'),
      accounts: path.join(dataDir, 'accounts.json'),
      assets: path.join(dataDir, 'assets.json'),
      portfolios: path.join(dataDir, 'portfolios.json'),
      orders: path.join(dataDir, 'orders.json'),
      trades: path.join(dataDir, 'trades.json'),
      marketHistory: path.join(dataDir, 'market-history.json'),
      marketEvents: path.join(dataDir, 'market-events.json'),
      marketState: path.join(dataDir, 'market-state.json'),
    };
  }

  configureDatabase(database, databaseDriver) {
    if (!database || !['postgres', 'mongo'].includes(databaseDriver)) {
      throw new Error('Database configuration is invalid.');
    }
    this.database = database;
    this.databaseDriver = databaseDriver;
    this.databaseInitialization = null;
    this.collectionWriteQueues = getDatabaseCollectionWriteQueues(database);
    this.databaseAssetReadCache = getDatabaseAssetReadCache(database, this.dataDir);
  }

  rememberAssetReadCache(records, refreshedAt = Date.now()) {
    if (!this.databaseAssetReadCache) return;
    this.databaseAssetReadCache.records = records.map(toPlainRecord);
    this.databaseAssetReadCache.refreshedAt = refreshedAt;
  }

  async ensureDatabaseInitialized() {
    if (!this.database) return;
    if (!this.databaseInitialization) {
      this.databaseInitialization = this.initializeDatabase();
    }
    try {
      await this.databaseInitialization;
    } catch (error) {
      this.databaseInitialization = null;
      throw error;
    }
  }

  async getDatabaseRecords(collectionName) {
    const repository = this.database[DATABASE_COLLECTIONS[collectionName].repository];
    const records = await repository.find({});
    if (!Array.isArray(records)) {
      throw new Error(`Database returned invalid records for ${collectionName}.`);
    }
    const normalized = records.map((record) => normalizeDatabaseRecord(collectionName, record));

    if (collectionName === 'marketHistory') {
      normalized.sort((left, right) =>
        left.assetId.localeCompare(right.assetId) || left.sequence - right.sequence
      );
    } else if (collectionName === 'marketEvents') {
      normalized.sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));
    } else if (collectionName === 'orders' || collectionName === 'trades') {
      normalized.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    } else if (collectionName === 'assets') {
      normalized.sort((left, right) => {
        if (left.assetId === right.assetId) return 0;
        if (left.assetId === DEFAULT_ASSET_ID) return -1;
        if (right.assetId === DEFAULT_ASSET_ID) return 1;
        return left.assetId.localeCompare(right.assetId);
      });
    }

    return normalized;
  }

  async upsertDatabaseRecord(collectionName, record) {
    const repository = this.database[DATABASE_COLLECTIONS[collectionName].repository];
    const data = toPlainRecord(record);

    if (this.databaseDriver === 'postgres') {
      return repository.upsert(data, DATABASE_COLLECTIONS[collectionName].keyFields);
    }

    return repository.update(databaseRecordFilter(collectionName, data), data);
  }

  async insertDatabaseRecords(collectionName, records) {
    const repository = this.database[DATABASE_COLLECTIONS[collectionName].repository];
    const groups = new Map();

    for (const record of records) {
      const data = toPlainRecord(record);
      const groupKey = this.databaseDriver === 'postgres'
        ? JSON.stringify(Object.keys(data).sort())
        : 'all';
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey).push(data);
    }

    for (const group of groups.values()) {
      for (let offset = 0; offset < group.length; offset += DATABASE_IMPORT_BATCH_SIZE) {
        await repository.insertMany(group.slice(offset, offset + DATABASE_IMPORT_BATCH_SIZE));
      }
    }
  }

  async writeDatabaseCollection(collectionName, records) {
    const repository = this.database[DATABASE_COLLECTIONS[collectionName].repository];
    const keyFields = DATABASE_COLLECTIONS[collectionName].keyFields;
    const existing = await this.getDatabaseRecords(collectionName);
    const existingByKey = new Map();
    for (const record of existing) {
      const key = databaseRecordKey(collectionName, record);
      if (existingByKey.has(key)) {
        throw new Error(`Duplicate database key found in ${collectionName}.`);
      }
      existingByKey.set(key, record);
    }
    const nextByKey = new Map();

    for (const record of records) {
      const data = toPlainRecord(record);
      const key = databaseRecordKey(collectionName, data);
      if (nextByKey.has(key)) {
        throw new Error(`Chave duplicada ao persistir ${collectionName}.`);
      }
      nextByKey.set(key, data);
      const previous = existingByKey.get(key);
      if (!previous || stableStringify(previous) !== stableStringify(data)) {
        await this.upsertDatabaseRecord(collectionName, data);
      }
    }

    const removed = [...existingByKey.entries()]
      .filter(([key]) => !nextByKey.has(key))
      .map(([, record]) => record);

    if (removed.length > 0) {
      if (this.databaseDriver === 'mongo') {
        for (const record of removed) {
          await repository.delete(databaseRecordFilter(collectionName, record));
        }
      } else if (keyFields.length === 1) {
        const values = removed.map((record) => record[keyFields[0]]);
        await repository.deleteMany({ [keyFields[0]]: { $in: values } });
      } else {
        for (const record of removed) {
          await repository.deleteMany(databaseRecordFilter(collectionName, record));
        }
      }
    }
  }

  async initializeDatabase() {
    const settings = this.database.settings;
    const markerFilter = this.databaseDriver === 'mongo'
      ? { _id: DATABASE_CACHE_MARKER }
      : { settingKey: DATABASE_CACHE_MARKER };
    const existingMarker = await settings.find(markerFilter);
    if (existingMarker.length > 0) return;

    for (const collectionName of Object.keys(DATABASE_COLLECTIONS)) {
      const cache = await readJson(
        this.paths[collectionName],
        collectionName === 'marketState' ? null : [],
      );
      const cacheRecords = collectionName === 'marketState'
        ? (cache && typeof cache === 'object' && !Array.isArray(cache) ? [cache] : [])
        : (Array.isArray(cache) ? cache : []);
      if (cacheRecords.length === 0) continue;

      const validator = validators[collectionName];
      const isValid = collectionName === 'marketState'
        ? validator(cacheRecords[0])
        : validator(cacheRecords);
      if (!isValid) {
        throw new Error(`Invalid JSON cache for ${collectionName} migration.`);
      }

      const existing = await this.getDatabaseRecords(collectionName);
      const existingKeys = new Set(
        existing.map((record) => databaseRecordKey(collectionName, record)),
      );
      const missingRecords = [];
      for (const record of cacheRecords) {
        const data = toPlainRecord(record);
        const key = databaseRecordKey(collectionName, data);
        if (!existingKeys.has(key)) {
          missingRecords.push(data);
          existingKeys.add(key);
        }
      }
      await this.insertDatabaseRecords(collectionName, missingRecords);
    }

    const now = new Date().toISOString();
    const marker = {
      settingKey: DATABASE_CACHE_MARKER,
      settingValue: true,
      createdAt: now,
      updatedAt: now,
    };
    if (this.databaseDriver === 'mongo') {
      await settings.update({ _id: DATABASE_CACHE_MARKER }, marker);
    } else {
      await settings.upsert(marker, ['settingKey']);
    }
  }

  async readCollection(collectionName, fallback = []) {
    const filePath = this.paths[collectionName];
    if (!this.database) return readJson(filePath, fallback);

    await this.ensureDatabaseInitialized();
    const pendingWrite = this.collectionWriteQueues.get(collectionName);
    if (pendingWrite) await pendingWrite;
    if (collectionName === 'assets'
      && this.databaseAssetReadCache.records
      && Date.now() - this.databaseAssetReadCache.refreshedAt < DATABASE_ASSET_CACHE_TTL_MS) {
      return this.databaseAssetReadCache.records;
    }

    const records = await this.getDatabaseRecords(collectionName);
    if (!validators[collectionName](records)) {
      throw new Error(`Invalid database data for ${collectionName}.`);
    }
    await this.writeCacheIfChanged(collectionName, records, validators[collectionName], fallback);
    if (collectionName === 'assets') this.rememberAssetReadCache(records);
    return records;
  }

  async writeCacheIfChanged(collectionName, records, validator, fallback = []) {
    const current = await readJson(this.paths[collectionName], fallback);
    if (stableStringify(current) !== stableStringify(records)) {
      await writeJson(this.paths[collectionName], records, validator);
    }
  }

  async writeCollection(collectionName, records, validator) {
    if (validator(records) === false) {
      throw new Error(`Validation failed while saving ${collectionName}.`);
    }

    if (!this.database) {
      await writeJson(this.paths[collectionName], records, validator);
      return;
    }

    await this.ensureDatabaseInitialized();
    await this.enqueueCollectionWrite(collectionName, async () => {
      await this.writeDatabaseCollection(collectionName, records);
      await this.writeCacheIfChanged(collectionName, records, validator);
      if (collectionName === 'assets') this.rememberAssetReadCache(records);
    });
  }

  async enqueueCollectionWrite(collectionName, operation) {
    const previousWrite = this.collectionWriteQueues.get(collectionName) || Promise.resolve();
    const currentWrite = previousWrite
      .catch(() => {})
      .then(operation);
    this.collectionWriteQueues.set(collectionName, currentWrite);
    try {
      await currentWrite;
    } finally {
      if (this.collectionWriteQueues.get(collectionName) === currentWrite) {
        this.collectionWriteQueues.delete(collectionName);
      }
    }
  }

  // ==================== OPERAÇÕES DE CONTAS ====================

  /**
   * Retorna todas as contas registradas.
   * @returns {Promise<Array<object>>}
   */
  async getAccounts() {
    const list = await this.readCollection('accounts', []);
    return Array.isArray(list) ? toDomainRecords(account, list) : [];
  }

  /**
   * Busca conta por accountId.
   * @param {string} accountId
   * @returns {Promise<object | null>}
   */
  async getAccount(accountId) {
    const accounts = await this.getAccounts();
    return accounts.find((acc) => acc.accountId === accountId) || null;
  }

  /**
   * Busca conta por username.
   * @param {string} username
   * @returns {Promise<object | null>}
   */
  async getAccountByUsername(username) {
    if (!username) return null;
    const lower = username.toLowerCase();
    const accounts = await this.getAccounts();
    return accounts.find((acc) => typeof acc.username === 'string' && acc.username.toLowerCase() === lower) || null;
  }

  /**
   * Busca conta por hash da chave de API.
   * @param {string} keyHash
   * @returns {Promise<object | null>}
   */
  async getAccountByKeyHash(keyHash) {
    if (!keyHash) return null;
    const accounts = await this.getAccounts();
    return accounts.find((acc) => acc.keyHash === keyHash) || null;
  }

  /**
   * Cria e persiste uma nova conta.
   * @param {object} accountData
   * @returns {Promise<object>}
   */
  async createAccount(accountData) {
    const accounts = await this.getAccounts();
    if (accounts.some((acc) => acc.accountId === accountData.accountId)) {
      throw new Error(`Conta com ID ${accountData.accountId} já existe.`);
    }
    const newAccount = new account({
      accountId: accountData.accountId,
      username: accountData.username,
      keyHash: accountData.keyHash,
      balance: roundMoney(accountData.balance ?? 0),
      createdAt: accountData.createdAt || new Date().toISOString(),
      updatedAt: accountData.updatedAt || accountData.createdAt || new Date().toISOString(),
    });
    accounts.push(newAccount);
    await this.writeCollection('accounts', accounts, validators.accounts);
    return newAccount;
  }

  /**
   * Atualiza dados de uma conta existente.
   * @param {string} accountId
   * @param {object} updates
   * @returns {Promise<object>}
   */
  async updateAccount(accountId, updates) {
    const accounts = await this.getAccounts();
    const index = accounts.findIndex((acc) => acc.accountId === accountId);
    if (index === -1) throw new Error(`Conta não encontrada: ${accountId}`);

    const existing = accounts[index];
    const updated = new account({
      ...existing,
      ...updates,
      balance: updates.balance !== undefined ? roundMoney(updates.balance) : existing.balance,
      updatedAt: new Date().toISOString(),
    });
    accounts[index] = updated;
    await this.writeCollection('accounts', accounts, validators.accounts);
    return updated;
  }

  // ==================== OPERAÇÕES DE CATEGORIAS ====================

  async getCategories() {
    const list = await this.readCollection('categories', []);
    if (list.length === 0) {
      const now = new Date().toISOString();
      const seeded = DEFAULT_CATEGORIES.map((categoryData) => new category({
        ...categoryData,
        createdAt: now,
        updatedAt: now,
      }));
      await this.writeCollection('categories', seeded, validators.categories);
      return seeded;
    }
    return toDomainRecords(category, list);
  }

  async getCategoryBySlug(slug) {
    if (!slug) return null;
    const categories = await this.getCategories();
    return categories.find((category) => category.slug === slug) || null;
  }

  async upsertCategory(categoryData) {
    if (!categoryData || typeof categoryData !== 'object') {
      throw new Error('Categoria inválida.');
    }
    const slug = String(categoryData.slug || '').trim().toLowerCase();
    if (!slug || typeof categoryData.name !== 'string' || !categoryData.name.trim()) {
      throw new Error('Nome e slug da categoria são obrigatórios.');
    }
    const categories = await this.getCategories();
    const index = categories.findIndex((category) => category.categoryId === categoryData.categoryId);
    const slugIndex = categories.findIndex((category) => category.slug === slug);
    if (slugIndex >= 0 && slugIndex !== index) {
      throw new Error(`Já existe uma categoria com o slug "${slug}".`);
    }
    const now = new Date().toISOString();
    const updatedCategory = new category({
      categoryId: categoryData.categoryId || `cat-${slug}`,
      name: categoryData.name.trim(),
      description: typeof categoryData.description === 'string' ? categoryData.description.trim() : '',
      slug,
      active: categoryData.active !== false,
      createdAt: categoryData.createdAt || (index >= 0 ? categories[index].createdAt : now),
      updatedAt: now,
    });
    if (index >= 0) {
      categories[index] = updatedCategory;
    } else {
      categories.push(updatedCategory);
    }
    await this.writeCollection('categories', categories, validators.categories);
    return updatedCategory;
  }

  // ==================== OPERAÇÕES DE ATIVOS ====================

  /**
   * Retorna todos os ativos negociáveis.
   * @returns {Promise<Array<object>>}
   */
  async getAssets() {
    const list = await this.readCollection('assets', []);
    return Array.isArray(list) ? toDomainRecords(asset, list) : [];
  }

  /**
   * Busca ativo por ID.
   * @param {string} assetId
   * @returns {Promise<object | null>}
   */
  async getAsset(assetId) {
    const assets = await this.getAssets();
    return assets.find((asset) => asset.assetId === assetId) || null;
  }

  /**
   * Cria ou atualiza um ativo.
   * @param {object} assetData
   * @returns {Promise<object>}
   */
  async upsertAsset(assetData) {
    if (!assetData || typeof assetData !== 'object'
      || typeof assetData.assetId !== 'string'
      || typeof assetData.symbol !== 'string'
      || typeof assetData.name !== 'string'
      || !Number.isFinite(assetData.currentPrice)
      || assetData.currentPrice <= 0) {
      throw new Error('Ticker inválido.');
    }
    const assets = await this.getAssets();
    const index = assets.findIndex((a) => a.assetId === assetData.assetId);
    const existing = index >= 0 ? assets[index] : null;
    const dataSource = assetData.dataSource || existing?.dataSource || 'simulated';
    const duplicate = assets.find((asset) =>
      asset.assetId !== assetData.assetId
      && asset.symbol === assetData.symbol
      && (asset.dataSource || 'simulated') === dataSource
    );
    if (duplicate) {
      throw new Error(`Já existe o símbolo "${assetData.symbol}" na fonte "${dataSource}".`);
    }
    const metadata = inferTickerMetadata({
      ...existing,
      ...assetData,
      market: assetData.market ?? existing?.market,
      instrumentClass: assetData.instrumentClass ?? existing?.instrumentClass,
      categorySlug: assetData.categorySlug ?? existing?.categorySlug,
      quoteCurrency: assetData.quoteCurrency ?? existing?.quoteCurrency,
      underlyingAsset: assetData.underlyingAsset ?? existing?.underlyingAsset,
      optionDetails: assetData.optionDetails ?? existing?.optionDetails,
    });
    const rawReferencePrice = assetData.referencePrice ?? existing?.referencePrice ?? assetData.currentPrice;
    const referencePrice = Number.isFinite(rawReferencePrice) && rawReferencePrice > 0
      ? roundMoney(rawReferencePrice)
      : roundMoney(assetData.currentPrice);
    const rawVolatility = assetData.volatility ?? existing?.volatility;
    const volatility = Number.isFinite(rawVolatility) && rawVolatility > 0
      ? Number(rawVolatility)
      : undefined;
    const updated = new asset({
      assetId: assetData.assetId,
      symbol: assetData.symbol,
      name: assetData.name,
      description: typeof assetData.description === 'string'
        ? assetData.description
        : existing?.description || '',
      categorySlug: metadata.categorySlug || DEFAULT_ASSET_CATEGORY_SLUG,
      assetType: assetData.assetType || existing?.assetType || 'simulated',
      market: metadata.market,
      instrumentClass: metadata.instrumentClass,
      quoteCurrency: metadata.quoteCurrency || 'USD',
      ...(metadata.underlyingAsset ? { underlyingAsset: metadata.underlyingAsset } : {}),
      ...(metadata.optionDetails ? { optionDetails: metadata.optionDetails } : {}),
      dataSource: assetData.dataSource || existing?.dataSource || 'simulated',
      operationalStatus: assetData.operationalStatus || existing?.operationalStatus || 'active',
      currentPrice: roundMoney(assetData.currentPrice),
      referencePrice,
      ...(volatility !== undefined ? { volatility } : {}),
      createdAt: assetData.createdAt || existing?.createdAt || assetData.updatedAt || new Date().toISOString(),
      updatedAt: assetData.updatedAt || new Date().toISOString(),
    });
    if (index >= 0) {
      assets[index] = updated;
    } else {
      assets.push(updated);
    }
    await this.writeCollection('assets', assets, validators.assets);
    return updated;
  }

  /**
   * Garante que os tickers padrão existam sem sobrescrever preços/estados de ativos já cadastrados.
   * @param {Array<object>} [defaults=DEFAULT_TICKERS]
   * @returns {Promise<{ added: Array<string>, total: number }>}
   */
  async seedDefaultAssets(defaults = DEFAULT_TICKERS) {
    const assets = await this.getAssets();
    const existingIds = new Set(assets.map((asset) => asset.assetId));
    const added = [];
    const now = new Date().toISOString();

    for (const ticker of defaults) {
      if (existingIds.has(ticker.assetId)) continue;
      const metadata = inferTickerMetadata(ticker);
      assets.push(new asset({
        ...ticker,
        categorySlug: metadata.categorySlug || ticker.categorySlug || DEFAULT_ASSET_CATEGORY_SLUG,
        market: metadata.market,
        instrumentClass: metadata.instrumentClass,
        quoteCurrency: metadata.quoteCurrency,
        ...(metadata.underlyingAsset ? { underlyingAsset: metadata.underlyingAsset } : {}),
        ...(metadata.optionDetails ? { optionDetails: metadata.optionDetails } : {}),
        currentPrice: roundMoney(ticker.currentPrice),
        referencePrice: roundMoney(ticker.referencePrice ?? ticker.currentPrice),
        createdAt: now,
        updatedAt: now,
      }));
      existingIds.add(ticker.assetId);
      added.push(ticker.assetId);
    }

    if (added.length > 0) {
      await this.writeCollection('assets', assets, validators.assets);
    }
    return { added, total: assets.length };
  }

  /**
   * Atualiza o preço atual de um ativo.
   * @param {string} assetId
   * @param {number} currentPrice
   * @param {string} [updatedAt]
   * @returns {Promise<object>}
   */
  async updateAssetPrice(assetId, currentPrice, updatedAt = new Date().toISOString()) {
    if (this.database) {
      await this.ensureDatabaseInitialized();
      return this.enqueueCollectionWrite('assets', async () => {
        const repository = this.database[DATABASE_COLLECTIONS.assets.repository];
        let cachedAssets = this.databaseAssetReadCache.records
          || await readJson(this.paths.assets, null);
        if (cachedAssets === null) {
          cachedAssets = await this.getDatabaseRecords('assets');
          if (!validators.assets(cachedAssets)) {
            throw new Error('Invalid database asset data.');
          }
          await this.writeCacheIfChanged('assets', cachedAssets, validators.assets);
          this.rememberAssetReadCache(cachedAssets);
        }
        if (!validators.assets(cachedAssets)) {
          throw new Error('Invalid JSON cache for assets.');
        }

        const cachedIndex = cachedAssets.findIndex((record) => record.assetId === assetId);
        if (cachedIndex === -1) throw new Error(`Asset not found: ${assetId}`);
        let updatedAsset = {
          ...cachedAssets[cachedIndex],
          currentPrice: roundMoney(currentPrice),
          updatedAt,
        };
        if (!validators.assets([updatedAsset])) {
          throw new Error(`Invalid price update for asset ${assetId}.`);
        }

        if (this.databaseDriver === 'postgres') {
          const databaseAsset = await repository.update(
            { assetId },
            { currentPrice: updatedAsset.currentPrice, updatedAt },
          );
          if (!databaseAsset) throw new Error(`Asset not found: ${assetId}`);
          updatedAsset = normalizeDatabaseRecord('assets', databaseAsset);
        } else {
          const records = await repository.find({ assetId });
          if (!Array.isArray(records)) {
            throw new Error('Database returned invalid asset records.');
          }
          if (records.length === 0) throw new Error(`Asset not found: ${assetId}`);
          if (records.length > 1) throw new Error(`Duplicate database asset key: ${assetId}`);
          updatedAsset = normalizeDatabaseRecord('assets', records[0]);
          updatedAsset.currentPrice = roundMoney(currentPrice);
          updatedAsset.updatedAt = updatedAt;
          await this.upsertDatabaseRecord('assets', updatedAsset);
        }

        const nextAssets = [...cachedAssets];
        nextAssets[cachedIndex] = updatedAsset;
        await writeJson(this.paths.assets, nextAssets, validators.assets);
        const refreshedAt = this.databaseAssetReadCache.records
          ? this.databaseAssetReadCache.refreshedAt
          : 0;
        this.rememberAssetReadCache(nextAssets, refreshedAt);
        return new asset(updatedAsset);
      });
    }

    const assets = await this.getAssets();
    const currentAsset = assets.find((a) => a.assetId === assetId);
    if (!currentAsset) throw new Error(`Ativo não encontrado: ${assetId}`);
    currentAsset.currentPrice = roundMoney(currentPrice);
    currentAsset.updatedAt = updatedAt;
    await this.writeCollection('assets', assets, validators.assets);
    return currentAsset;
  }

  // ==================== OPERAÇÕES DE PORTFÓLIO / POSIÇÃO ====================

  /**
   * Retorna todas as posições em custódia.
   * @returns {Promise<Array<object>>}
   */
  async getPortfolios() {
    const list = await this.readCollection('portfolios', []);
    return Array.isArray(list) ? toPortfolioRecords(list) : [];
  }

  /**
   * Busca posição de um usuário em um ativo específico.
   * @param {string} accountId
   * @param {string} [assetId=DEFAULT_ASSET_ID]
   * @returns {Promise<object | null>}
   */
  async getPortfolio(accountId, assetId = DEFAULT_ASSET_ID) {
    const portfolios = await this.getPortfolios();
    return portfolios.find((pos) => pos.accountId === accountId && pos.assetId === assetId) || null;
  }

  /**
   * Retorna todas as posições de uma conta.
   * @param {string} accountId
   * @returns {Promise<Array<object>>}
   */
  async getPortfoliosByAccount(accountId) {
    const portfolios = await this.getPortfolios();
    return portfolios.filter((pos) => pos.accountId === accountId);
  }

  /**
   * Atualiza ou cria a posição de um usuário.
   * @param {string} accountId
   * @param {string} assetId
   * @param {{ quantity: number, averagePrice?: number, updatedAt?: string }} updates
   * @returns {Promise<object>}
   */
  async updatePortfolio(accountId, assetId, updates) {
    const portfolios = await this.getPortfolios();
    const index = portfolios.findIndex((p) => p.accountId === accountId && p.assetId === assetId);
    const existing = index >= 0 ? portfolios[index] : null;

    const quantity = roundAsset(updates.quantity !== undefined ? updates.quantity : existing?.quantity ?? 0);
    const averagePrice = updates.averagePrice !== undefined
      ? roundMoney(updates.averagePrice)
      : existing?.averagePrice ?? 0;
    const updatedAt = updates.updatedAt || new Date().toISOString();

    const entry = new portifolio({
      ...(existing || {}),
      accountId,
      assetId,
      quantity,
      averagePrice,
      updatedAt,
    });

    if (index >= 0) {
      portfolios[index] = entry;
    } else {
      portfolios.push(entry);
    }

    await this.writeCollection('portfolios', portfolios, validators.portfolios);
    return entry;
  }

  // ==================== OPERAÇÕES DE ORDENS ====================

  /**
   * Retorna ordens registradas.
   * @returns {Promise<Array<object>>}
   */
  async getOrders() {
    const list = await this.readCollection('orders', []);
    return Array.isArray(list) ? toDomainRecords(order, list) : [];
  }

  /**
   * Cria e persiste uma nova ordem.
   * @param {object} orderData
   * @returns {Promise<object>}
   */
  async createOrder(orderData) {
    const orders = await this.getOrders();
    const newOrder = new order({
      orderId: orderData.orderId || orderData.id,
      accountId: orderData.accountId,
      assetId: orderData.assetId || DEFAULT_ASSET_ID,
      side: orderData.side || orderData.type,
      quantity: roundAsset(orderData.quantity ?? orderData.amount ?? 0),
      price: roundMoney(orderData.price ?? 0),
      limitPrice: orderData.limitPrice !== undefined ? roundMoney(orderData.limitPrice) : null,
      total: roundMoney(orderData.total ?? 0),
      impactPercent: Number(Number(orderData.impactPercent || 0).toFixed(4)),
      status: orderData.status || 'FILLED',
      createdAt: orderData.createdAt || orderData.timestamp || new Date().toISOString(),
      updatedAt: orderData.updatedAt || orderData.timestamp || new Date().toISOString(),
    });
    orders.unshift(newOrder);
    await this.writeCollection('orders', orders, validators.orders);
    return newOrder;
  }

  // ==================== OPERAÇÕES DE NEGOCIAÇÕES (TRADES) ====================

  /**
   * Retorna o histórico oficial de negociações.
   * @returns {Promise<Array<object>>}
   */
  async getTrades() {
    const list = await this.readCollection('trades', []);
    return Array.isArray(list) ? toDomainRecords(trade, list) : [];
  }

  /**
   * Retorna as negociações públicas mais recentes.
   * @param {number} [limit=50]
   * @returns {Promise<Array<object>>}
   */
  async getRecentTrades(limit = 50) {
    const trades = await this.getTrades();
    return trades.slice(0, limit);
  }

  /**
   * Retorna histórico de negociações de uma conta específica.
   * @param {string} accountId
   * @param {number} [limit=100]
   * @returns {Promise<Array<object>>}
   */
  async getTradesByAccount(accountId, limit = 100) {
    const trades = await this.getTrades();
    return trades
      .filter((trade) => trade.accountId === accountId)
      .slice(0, limit);
  }

  /**
   * Registra uma nova negociação oficial (fonte única).
   * @param {object} tradeData
   * @returns {Promise<object>}
   */
  async createTrade(tradeData) {
    const trades = await this.getTrades();
    const newTrade = new trade({
      tradeId: tradeData.tradeId || tradeData.id,
      orderId: tradeData.orderId || tradeData.id,
      accountId: tradeData.accountId,
      username: tradeData.username,
      assetId: tradeData.assetId || DEFAULT_ASSET_ID,
      side: tradeData.side || tradeData.type,
      quantity: roundAsset(tradeData.quantity ?? tradeData.amount ?? 0),
      price: roundMoney(tradeData.price ?? 0),
      total: roundMoney(tradeData.total ?? 0),
      impactPercent: Number(Number(tradeData.impactPercent || 0).toFixed(4)),
      createdAt: tradeData.createdAt || tradeData.timestamp || new Date().toISOString(),
    });
    trades.unshift(newTrade);
    await this.writeCollection('trades', trades, validators.trades);
    return newTrade;
  }

  // ==================== HISTÓRICO DE PREÇOS DO MERCADO ====================

  /**
   * Retorna o histórico de preços.
   * @param {string} [assetId=DEFAULT_ASSET_ID]
   * @param {number} [limit=50]
   * @returns {Promise<Array<object>>}
   */
  async getMarketHistory(assetId = DEFAULT_ASSET_ID, limit = 50) {
    const list = await this.readCollection('marketHistory', []);
    const filtered = Array.isArray(list)
      ? list.filter((tick) => !tick.assetId || tick.assetId === assetId)
      : [];
    return toDomainRecords(MarketHistory, filtered.slice(-limit));
  }

  /**
   * Salva o histórico completo de preços.
   * @param {Array<object>} history
   * @returns {Promise<void>}
   */
  async saveMarketHistory(history) {
    await this.writeCollection(
      'marketHistory',
      toDomainRecords(MarketHistory, history),
      validators.marketHistory,
    );
  }

  async persistMarketTick(assetId, tick, history) {
    if (!this.database || this.databaseDriver !== 'postgres') {
      await this.appendAssetMarketHistory(assetId, history);
      await this.updateAssetPrice(assetId, tick.price, tick.updatedAt);
      return;
    }

    await this.ensureDatabaseInitialized();
    if (!tick || typeof tick !== 'object') {
      throw new Error('Invalid market tick data.');
    }
    if (!Array.isArray(history)) {
      throw new Error('Invalid market history data.');
    }

    const normalizedTick = new MarketHistory({
      assetId,
      sequence: Number(tick.sequence),
      price: roundMoney(Number(tick.price)),
      updatedAt: tick.updatedAt || new Date().toISOString(),
    });
    const normalizedHistory = history
      .filter((point) =>
        Number.isInteger(point.sequence) && Number.isFinite(point.price) && point.price > 0
      )
      .map((point) => new MarketHistory({
        assetId,
        sequence: point.sequence,
        price: roundMoney(point.price),
        updatedAt: point.updatedAt || new Date().toISOString(),
      }))
      .slice(-50);

    if (!validators.marketHistory([normalizedTick])
      || !validators.marketHistory(normalizedHistory)
      || !normalizedHistory.some((point) => point.sequence === normalizedTick.sequence)) {
      throw new Error('Invalid market tick data.');
    }

    return new Promise((resolve, reject) => {
      this.pendingMarketTicks.push({
        assetId,
        tick: toPlainRecord(normalizedTick),
        history: normalizedHistory.map(toPlainRecord),
        resolve,
        reject,
      });
      this.scheduleMarketTickFlush();
    });
  }

  scheduleMarketTickFlush() {
    if (this.marketTickFlushTimer) return;
    this.marketTickFlushTimer = setTimeout(() => {
      this.marketTickFlushTimer = null;
      this.flushMarketTickBatch();
    }, DATABASE_TICKER_BATCH_DELAY_MS);
  }

  async flushMarketTickBatch() {
    if (this.marketTickFlushPromise) return this.marketTickFlushPromise;
    if (this.marketTickFlushTimer) {
      clearTimeout(this.marketTickFlushTimer);
      this.marketTickFlushTimer = null;
    }

    const batch = this.pendingMarketTicks.splice(0, DATABASE_TICKER_BATCH_SIZE);
    if (batch.length === 0) return;

    this.marketTickFlushPromise = this.persistMarketTickBatch(batch)
      .then(() => batch.forEach(({ resolve }) => resolve()))
      .catch((error) => batch.forEach(({ reject }) => reject(error)))
      .finally(() => {
        this.marketTickFlushPromise = null;
        if (this.pendingMarketTicks.length > 0) this.scheduleMarketTickFlush();
      });
    return this.marketTickFlushPromise;
  }

  async persistMarketTickBatch(batch) {
    await this.enqueueCollectionWrite('assets', () =>
      this.enqueueCollectionWrite('marketHistory', async () => {
        const historyRows = new Map();
        const latestHistoryByAsset = new Map();
        const latestTickByAsset = new Map();
        const writesByAsset = new Map();

        for (const entry of batch) {
          historyRows.set(
            `${entry.assetId}\u0000${entry.tick.sequence}`,
            entry.tick,
          );
          latestHistoryByAsset.set(entry.assetId, entry.history);
          latestTickByAsset.set(entry.assetId, entry.tick);
          writesByAsset.set(entry.assetId, (writesByAsset.get(entry.assetId) || 0) + 1);
        }

        const assetUpdates = [...latestTickByAsset.entries()].map(([assetId, tick]) => ({
          assetId,
          currentPrice: tick.price,
          updatedAt: tick.updatedAt,
        }));
        const nextWriteCounts = new Map();
        const pruneByAsset = new Map();
        for (const [assetId, writeCount] of writesByAsset) {
          let nextCount = (this.marketHistoryWriteCounts.get(assetId) || 0) + writeCount;
          if (nextCount >= DATABASE_HISTORY_PRUNE_INTERVAL) {
            const oldestRetainedSequence = latestHistoryByAsset.get(assetId)[0].sequence;
            pruneByAsset.set(assetId, oldestRetainedSequence);
            nextCount %= DATABASE_HISTORY_PRUNE_INTERVAL;
          }
          nextWriteCounts.set(assetId, nextCount);
        }

        let cachedAssets = this.databaseAssetReadCache.records
          || await readJson(this.paths.assets, null);
        if (cachedAssets === null) {
          cachedAssets = await this.getDatabaseRecords('assets');
        }
        if (!validators.assets(cachedAssets)) {
          throw new Error('Invalid database or JSON cache for assets.');
        }

        const nextAssets = [...cachedAssets];
        for (const update of assetUpdates) {
          const index = nextAssets.findIndex((assetRecord) => assetRecord.assetId === update.assetId);
          if (index === -1) throw new Error(`Asset not found: ${update.assetId}`);
          nextAssets[index] = {
            ...nextAssets[index],
            currentPrice: update.currentPrice,
            updatedAt: update.updatedAt,
          };
        }
        if (!validators.assets(nextAssets)) {
          throw new Error('Invalid asset data in ticker batch.');
        }

        let cachedHistory = await readJson(this.paths.marketHistory, null);
        if (cachedHistory === null) {
          cachedHistory = await this.getDatabaseRecords('marketHistory');
        }
        if (!validators.marketHistory(cachedHistory)) {
          throw new Error('Invalid database or JSON cache for market history.');
        }

        const historyAssets = new Set(latestHistoryByAsset.keys());
        const cachedPreserved = cachedHistory.filter((point) =>
          point.assetId && !historyAssets.has(point.assetId)
        );
        const cachedLegacy = cachedHistory.filter((point) =>
          !point.assetId && historyAssets.has(DEFAULT_ASSET_ID)
        );
        const nextHistory = toDomainRecords(MarketHistory, [
          ...cachedPreserved,
          ...cachedLegacy,
          ...[...latestHistoryByAsset.values()].flat(),
        ]);
        if (!validators.marketHistory(nextHistory)) {
          throw new Error('Invalid market history data in ticker batch.');
        }

        const repository = this.database[DATABASE_COLLECTIONS.assets.repository];
        const result = await repository.query(
          `WITH history_input AS (
             SELECT "assetId", "sequence", "price", "updatedAt"
             FROM jsonb_populate_recordset(NULL::public."marketHistory", $1::jsonb)
           ),
           asset_input AS (
             SELECT "assetId", "currentPrice", "updatedAt"
             FROM jsonb_populate_recordset(NULL::public.asset, $2::jsonb)
           ),
           prune_input AS (
             SELECT "assetId", "sequence"
             FROM jsonb_populate_recordset(NULL::public."marketHistory", $3::jsonb)
           ),
           history_write AS (
             INSERT INTO public."marketHistory" ("assetId", "sequence", "price", "updatedAt")
             SELECT "assetId", "sequence", "price", "updatedAt"
             FROM history_input
             ON CONFLICT ("assetId", "sequence") DO UPDATE
               SET "price" = EXCLUDED."price", "updatedAt" = EXCLUDED."updatedAt"
             RETURNING "assetId"
           ),
           asset_write AS (
             UPDATE public.asset AS target
             SET "currentPrice" = updates."currentPrice",
                 "updatedAt" = updates."updatedAt"
             FROM asset_input AS updates
             WHERE target."assetId" = updates."assetId"
             RETURNING target."assetId"
           ),
           history_prune AS (
             DELETE FROM public."marketHistory" AS existing
             USING prune_input AS cutoff
             WHERE existing."assetId" = cutoff."assetId"
               AND existing."sequence" < cutoff."sequence"
             RETURNING existing."assetId"
           )
           SELECT
             (SELECT count(*) FROM history_write) AS history_count,
             (SELECT count(*) FROM asset_write) AS asset_count,
             (SELECT count(*) FROM history_prune) AS pruned_count`,
          [
            JSON.stringify([...historyRows.values()]),
            JSON.stringify(assetUpdates),
            JSON.stringify([...pruneByAsset].map(([batchAssetId, sequence]) => ({
              assetId: batchAssetId,
              sequence,
            }))),
          ],
        );

        const counts = result && Array.isArray(result.rows) ? result.rows[0] : null;
        if (!counts
          || Number(counts.history_count) !== historyRows.size
          || Number(counts.asset_count) !== assetUpdates.length) {
          throw new Error('PostgreSQL did not persist the complete ticker batch.');
        }

        for (const [assetId, writeCount] of nextWriteCounts) {
          this.marketHistoryWriteCounts.set(assetId, writeCount);
        }

        const refreshedAt = this.databaseAssetReadCache.records
          ? this.databaseAssetReadCache.refreshedAt
          : 0;
        await writeJson(this.paths.assets, nextAssets, validators.assets);
        this.rememberAssetReadCache(nextAssets, refreshedAt);
        await writeJson(this.paths.marketHistory, nextHistory, validators.marketHistory);
      }),
    );
  }

  async appendAssetMarketHistory(assetId, history) {
    if (!this.database) return this.saveAssetMarketHistory(assetId, history);
    await this.ensureDatabaseInitialized();

    const assetHistory = history
      .filter((tick) => Number.isInteger(tick.sequence) && Number.isFinite(tick.price) && tick.price > 0)
      .map((tick) => new MarketHistory({
        assetId,
        sequence: tick.sequence,
        price: roundMoney(tick.price),
        updatedAt: tick.updatedAt || new Date().toISOString(),
      }))
      .sort((left, right) => left.sequence - right.sequence);
    if (!validators.marketHistory(assetHistory) || assetHistory.length === 0) {
      throw new Error('Invalid market history data.');
    }

    await this.enqueueCollectionWrite('marketHistory', async () => {
      const repository = this.database[DATABASE_COLLECTIONS.marketHistory.repository];
      await this.upsertDatabaseRecord('marketHistory', assetHistory.at(-1));

      const writesSincePrune = (this.marketHistoryWriteCounts.get(assetId) || 0) + 1;
      if (writesSincePrune >= DATABASE_HISTORY_PRUNE_INTERVAL) {
        await repository.deleteMany({
          assetId,
          sequence: { $lt: assetHistory[0].sequence },
        });
        this.marketHistoryWriteCounts.set(assetId, 0);
      } else {
        this.marketHistoryWriteCounts.set(assetId, writesSincePrune);
      }

      let cachedHistory = await readJson(this.paths.marketHistory, null);
      if (cachedHistory === null) {
        cachedHistory = await this.getDatabaseRecords('marketHistory');
      }
      if (!validators.marketHistory(cachedHistory)) {
        throw new Error('Invalid JSON cache for market history.');
      }

      const cachedPreserved = cachedHistory.filter((tick) =>
        tick.assetId && tick.assetId !== assetId
      );
      const cachedLegacy = cachedHistory.filter((tick) =>
        !tick.assetId && assetId === DEFAULT_ASSET_ID
      );
      const combined = toDomainRecords(MarketHistory, assetId === DEFAULT_ASSET_ID
        ? [...cachedPreserved, ...cachedLegacy, ...assetHistory]
        : [...cachedPreserved, ...assetHistory]);
      if (!validators.marketHistory(combined)) {
        throw new Error('Invalid JSON cache for market history.');
      }
      await writeJson(this.paths.marketHistory, combined, validators.marketHistory);
    });
  }

  async saveAssetMarketHistory(assetId, history) {
    if (this.database) await this.ensureDatabaseInitialized();
    await this.enqueueCollectionWrite('marketHistory', async () => {
      const assetHistory = history
        .filter((tick) => Number.isInteger(tick.sequence) && Number.isFinite(tick.price) && tick.price > 0)
        .map((tick) => new MarketHistory({
          assetId,
          sequence: tick.sequence,
          price: roundMoney(tick.price),
          updatedAt: tick.updatedAt || new Date().toISOString(),
        }));

      if (!this.database) {
        const allHistory = await readJson(this.paths.marketHistory, []);
        const preserved = allHistory.filter((tick) =>
          tick.assetId && tick.assetId !== assetId
        );
        const legacyWithoutAsset = allHistory.filter((tick) =>
          !tick.assetId && assetId === DEFAULT_ASSET_ID
        );
        const combined = toDomainRecords(MarketHistory, assetId === DEFAULT_ASSET_ID
          ? [...preserved, ...legacyWithoutAsset, ...assetHistory]
          : [...preserved, ...assetHistory]);
        if (!validators.marketHistory(combined)) {
          throw new Error('Invalid market history data.');
        }
        await writeJson(this.paths.marketHistory, combined, validators.marketHistory);
        return;
      }

      if (!validators.marketHistory(assetHistory)) {
        throw new Error('Invalid market history data.');
      }

      const repository = this.database[DATABASE_COLLECTIONS.marketHistory.repository];
      const databaseRecords = await repository.find({ assetId });
      if (!Array.isArray(databaseRecords)) {
        throw new Error('Database returned invalid market history records.');
      }
      const existingHistory = databaseRecords.map((record) =>
        normalizeDatabaseRecord('marketHistory', record)
      );
      const existingByKey = new Map();
      for (const tick of existingHistory) {
        const key = databaseRecordKey('marketHistory', tick);
        if (existingByKey.has(key)) {
          throw new Error(`Duplicate database market history key for ${assetId}.`);
        }
        existingByKey.set(key, tick);
      }

      const nextKeys = new Set();
      for (const tick of assetHistory) {
        const key = databaseRecordKey('marketHistory', tick);
        if (nextKeys.has(key)) throw new Error('Duplicate market history key.');
        nextKeys.add(key);
        const previous = existingByKey.get(key);
        if (!previous || stableStringify(previous) !== stableStringify(tick)) {
          await this.upsertDatabaseRecord('marketHistory', tick);
        }
      }

      const removed = existingHistory.filter((tick) =>
        !nextKeys.has(databaseRecordKey('marketHistory', tick))
      );
      if (removed.length > 0) {
        if (this.databaseDriver === 'mongo') {
          for (const tick of removed) {
            await repository.delete({ assetId, sequence: tick.sequence });
          }
        } else {
          await repository.deleteMany({
            assetId,
            sequence: { $in: removed.map((tick) => tick.sequence) },
          });
        }
      }

      let cachedHistory = await readJson(this.paths.marketHistory, null);
      if (cachedHistory === null) {
        cachedHistory = await this.getDatabaseRecords('marketHistory');
      }
      if (!Array.isArray(cachedHistory)) {
        throw new Error('Invalid JSON cache for market history.');
      }
      const cachedPreserved = cachedHistory.filter((tick) =>
        tick.assetId && tick.assetId !== assetId
      );
      const cachedLegacy = cachedHistory.filter((tick) =>
        !tick.assetId && assetId === DEFAULT_ASSET_ID
      );
      const combined = toDomainRecords(MarketHistory, assetId === DEFAULT_ASSET_ID
        ? [...cachedPreserved, ...cachedLegacy, ...assetHistory]
        : [...cachedPreserved, ...assetHistory]);
      if (!validators.marketHistory(combined)) {
        throw new Error('Invalid JSON cache for market history.');
      }
      await writeJson(this.paths.marketHistory, combined, validators.marketHistory);
    });
  }

  // ==================== EVENTOS DE MERCADO ====================

  /**
   * Retorna os eventos de mercado registrados.
   * @param {number} [limit=50]
   * @returns {Promise<Array<object>>}
   */
  async getMarketEvents(limit = 50) {
    const list = await this.readCollection('marketEvents', []);
    return Array.isArray(list)
      ? toDomainRecords(MarketEvent, list.slice(0, limit))
      : [];
  }

  /**
   * Adiciona um evento ocorrido ao histórico de eventos.
   * @param {object} eventData
   * @returns {Promise<object>}
   */
  async appendMarketEvent(eventData) {
    const events = await this.getMarketEvents();
    const newEvent = new MarketEvent({
      eventId: eventData.eventId || eventData.id || `ev-${Date.now()}`,
      assetId: eventData.assetId || DEFAULT_ASSET_ID,
      category: eventData.category,
      title: eventData.title,
      description: eventData.description,
      impactPercent: Number(Number(eventData.impactPercent || 0).toFixed(4)),
      occurredAt: eventData.occurredAt || new Date().toISOString(),
    });
    events.unshift(newEvent);
    await this.writeCollection('marketEvents', events, validators.marketEvents);
    return newEvent;
  }

  // ==================== ESTADO OPERACIONAL DO MERCADO ====================

  /**
   * Retorna o estado operacional atual do mercado.
   * @returns {Promise<object | null>}
   */
  async getMarketState() {
    if (!this.database) {
      const state = await readJson(this.paths.marketState, null);
      return state && typeof state === 'object'
        ? new DomainMarketState(state)
        : null;
    }

    await this.ensureDatabaseInitialized();
    const pendingWrite = this.collectionWriteQueues.get('marketState');
    if (pendingWrite) await pendingWrite;
    const records = await this.getDatabaseRecords('marketState');
    const state = records.find((record) => record.assetId === DEFAULT_ASSET_ID) || null;
    if (state) {
      await this.writeCacheIfChanged('marketState', state, validators.marketState, null);
      return new DomainMarketState(state);
    }
    return null;
  }

  /**
   * Persiste o estado operacional do mercado.
   * @param {object} stateData
   * @returns {Promise<void>}
   */
  async updateMarketState(stateData) {
    const state = new DomainMarketState(stateData);
    if (!validators.marketState(state)) {
      throw new Error('Estado de mercado invÃ¡lido.');
    }

    if (!this.database) {
      await writeJson(this.paths.marketState, state, validators.marketState);
      return;
    }

    await this.ensureDatabaseInitialized();
    await this.enqueueCollectionWrite('marketState', async () => {
      await this.upsertDatabaseRecord('marketState', state);
      await this.writeCacheIfChanged('marketState', state, validators.marketState, null);
    });
  }

  // ==================== AGREGAÇÃO E COMPATIBILIDADE ====================

  /**
   * Retorna modelo completo da conta compatível com API e clientes web:
   * { accountId, username, balance, assetBalance, history }
   * @param {string} accountId
   * @returns {Promise<object | null>}
   */
  async getFullAccount(accountId) {
    const account = await this.getAccount(accountId);
    if (!account) return null;
    const portfolio = await this.getPortfolio(accountId, DEFAULT_ASSET_ID);
    const trades = await this.getTradesByAccount(accountId, 100);

    // Mapeia histórico no formato esperado pela API/clientes (com id e type)
    const history = trades.map((tr) => ({
      id: tr.tradeId || tr.orderId,
      timestamp: tr.createdAt,
      type: tr.side,
      side: tr.side,
      price: tr.price,
      amount: tr.quantity,
      total: tr.total,
      impactPercent: tr.impactPercent,
      accountId: tr.accountId,
      username: tr.username,
    }));

    return {
      accountId: account.accountId,
      username: account.username,
      balance: account.balance,
      assetBalance: portfolio?.quantity ?? 0,
      history,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    };
  }

  /**
   * Carrega estado integral sincronizado para inicialização do simulador em memória.
   * @returns {Promise<{ accounts: Array<object>, assets: Array<object>, portfolios: Array<object>, orders: Array<object>, trades: Array<object>, marketHistory: Array<object>, marketEvents: Array<object>, marketState: object | null }>}
   */
  async loadFullMarketState() {
    const [categories, accounts, assets, portfolios, orders, trades, marketHistory, marketEvents, marketState] = await Promise.all([
      this.getCategories(),
      this.getAccounts(),
      this.getAssets(),
      this.getPortfolios(),
      this.getOrders(),
      this.getTrades(),
      this.getMarketHistory(DEFAULT_ASSET_ID, Infinity),
      this.getMarketEvents(Infinity),
      this.getMarketState(),
    ]);

    return {
      categories,
      accounts,
      assets,
      portfolios,
      orders,
      trades,
      marketHistory,
      marketEvents,
      marketState,
    };
  }

  /**
   * Salva mutação integral do simulador persistindo de forma coordenada nos arquivos modulares.
   * @param {object} snapshot
   * @returns {Promise<void>}
   */
  async saveFullSnapshot(snapshot) {
    const writes = [];

    if (snapshot.categories) {
      writes.push(this.writeCollection('categories', domainCollections.categories(snapshot.categories), validators.categories));
    }
    if (snapshot.accounts) {
      writes.push(this.writeCollection('accounts', domainCollections.accounts(snapshot.accounts), validators.accounts));
    }
    if (snapshot.assets) {
      writes.push(this.writeCollection('assets', domainCollections.assets(snapshot.assets), validators.assets));
    }
    if (snapshot.portfolios) {
      writes.push(this.writeCollection('portfolios', domainCollections.portfolios(snapshot.portfolios), validators.portfolios));
    }
    if (snapshot.orders) {
      writes.push(this.writeCollection('orders', domainCollections.orders(snapshot.orders), validators.orders));
    }
    if (snapshot.trades) {
      writes.push(this.writeCollection('trades', domainCollections.trades(snapshot.trades), validators.trades));
    }
    if (snapshot.marketHistory) {
      writes.push(this.writeCollection('marketHistory', domainCollections.marketHistory(snapshot.marketHistory), validators.marketHistory));
    }
    if (snapshot.marketEvents) {
      writes.push(this.writeCollection('marketEvents', domainCollections.marketEvents(snapshot.marketEvents), validators.marketEvents));
    }
    if (snapshot.marketState) {
      writes.push(this.updateMarketState(domainCollections.marketState(snapshot.marketState)));
    }

    await Promise.all(writes);
  }

  /** Replaces every persisted collection; no previous records are retained. */
  async replaceFullSnapshot(snapshot) {
    const collections = [
      ['accounts', validators.accounts], ['assets', validators.assets],
      ['portfolios', validators.portfolios], ['orders', validators.orders],
      ['trades', validators.trades], ['marketHistory', validators.marketHistory],
      ['marketEvents', validators.marketEvents], ['marketState', validators.marketState],
    ];
    for (const [name, validator] of collections) {
      if (!validator(snapshot?.[name])) throw new Error(`Snapshot inválido: campo ${name} ausente ou inválido.`);
    }
    await Promise.all(collections
      .filter(([name]) => name !== 'marketState')
      .map(([name, validator]) => this.writeCollection(
        name,
        domainCollections[name]?.(snapshot[name]) || snapshot[name],
        validator,
      )));
    const marketState = domainCollections.marketState(snapshot.marketState);
    if (!validators.marketState(marketState)) {
      throw new Error('Invalid market state in backup snapshot.');
    }
    if (this.database) await this.ensureDatabaseInitialized();
    await this.enqueueCollectionWrite('marketState', async () => {
      if (this.database) {
        await this.writeDatabaseCollection('marketState', [marketState]);
        await this.writeCacheIfChanged('marketState', marketState, validators.marketState, null);
      } else {
        await writeJson(this.paths.marketState, marketState, validators.marketState);
      }
    });
    if (snapshot.categories && validators.categories(snapshot.categories)) {
      await this.writeCollection(
        'categories',
        domainCollections.categories(snapshot.categories),
        validators.categories,
      );
    } else {
      await this.getCategories();
    }
  }
}

export const marketRepository = new MarketRepository();

