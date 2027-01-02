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
export class MarketRepository {
  /**
   * @param {string} dataDir
   */
  constructor(dataDir = DATA_DIRECTORY) {
    this.dataDir = dataDir;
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

  // ==================== OPERAÇÕES DE CONTAS ====================

  /**
   * Retorna todas as contas registradas.
   * @returns {Promise<Array<object>>}
   */
  async getAccounts() {
    const list = await readJson(this.paths.accounts, []);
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
    await writeJson(this.paths.accounts, accounts, validators.accounts);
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
    await writeJson(this.paths.accounts, accounts, validators.accounts);
    return updated;
  }

  // ==================== OPERAÇÕES DE CATEGORIAS ====================

  async getCategories() {
    const list = await readJson(this.paths.categories, []);
    if (list.length === 0) {
      const now = new Date().toISOString();
      const seeded = DEFAULT_CATEGORIES.map((categoryData) => new category({
        ...categoryData,
        createdAt: now,
        updatedAt: now,
      }));
      await writeJson(this.paths.categories, seeded, validators.categories);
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
    await writeJson(this.paths.categories, categories, validators.categories);
    return updatedCategory;
  }

  // ==================== OPERAÇÕES DE ATIVOS ====================

  /**
   * Retorna todos os ativos negociáveis.
   * @returns {Promise<Array<object>>}
   */
  async getAssets() {
    const list = await readJson(this.paths.assets, []);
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
    await writeJson(this.paths.assets, assets, validators.assets);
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
      await writeJson(this.paths.assets, assets, validators.assets);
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
    const assets = await this.getAssets();
    const asset = assets.find((a) => a.assetId === assetId);
    if (!asset) throw new Error(`Ativo não encontrado: ${assetId}`);
    asset.currentPrice = roundMoney(currentPrice);
    asset.updatedAt = updatedAt;
    await writeJson(this.paths.assets, assets, validators.assets);
    return asset;
  }

  // ==================== OPERAÇÕES DE PORTFÓLIO / POSIÇÃO ====================

  /**
   * Retorna todas as posições em custódia.
   * @returns {Promise<Array<object>>}
   */
  async getPortfolios() {
    const list = await readJson(this.paths.portfolios, []);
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

    await writeJson(this.paths.portfolios, portfolios, validators.portfolios);
    return entry;
  }

  // ==================== OPERAÇÕES DE ORDENS ====================

  /**
   * Retorna ordens registradas.
   * @returns {Promise<Array<object>>}
   */
  async getOrders() {
    const list = await readJson(this.paths.orders, []);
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
    await writeJson(this.paths.orders, orders, validators.orders);
    return newOrder;
  }

  // ==================== OPERAÇÕES DE NEGOCIAÇÕES (TRADES) ====================

  /**
   * Retorna o histórico oficial de negociações.
   * @returns {Promise<Array<object>>}
   */
  async getTrades() {
    const list = await readJson(this.paths.trades, []);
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
    await writeJson(this.paths.trades, trades, validators.trades);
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
    const list = await readJson(this.paths.marketHistory, []);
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
    await writeJson(
      this.paths.marketHistory,
      toDomainRecords(MarketHistory, history),
      validators.marketHistory,
    );
  }

  async saveAssetMarketHistory(assetId, history) {
    const allHistory = await readJson(this.paths.marketHistory, []);
    const preserved = allHistory.filter((tick) =>
      tick.assetId && tick.assetId !== assetId
    );
    const legacyWithoutAsset = allHistory.filter((tick) =>
      !tick.assetId && assetId === DEFAULT_ASSET_ID
    );
    const assetHistory = history
      .filter((tick) => Number.isInteger(tick.sequence) && Number.isFinite(tick.price) && tick.price > 0)
      .map((tick) => new MarketHistory({
        assetId,
        sequence: tick.sequence,
        price: roundMoney(tick.price),
        updatedAt: tick.updatedAt || new Date().toISOString(),
      }));
    const combined = assetId === DEFAULT_ASSET_ID
      ? [...preserved, ...legacyWithoutAsset, ...assetHistory]
      : [...preserved, ...assetHistory];
    await writeJson(
      this.paths.marketHistory,
      toDomainRecords(MarketHistory, combined),
      validators.marketHistory,
    );
  }

  // ==================== EVENTOS DE MERCADO ====================

  /**
   * Retorna os eventos de mercado registrados.
   * @param {number} [limit=50]
   * @returns {Promise<Array<object>>}
   */
  async getMarketEvents(limit = 50) {
    const list = await readJson(this.paths.marketEvents, []);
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
    await writeJson(this.paths.marketEvents, events, validators.marketEvents);
    return newEvent;
  }

  // ==================== ESTADO OPERACIONAL DO MERCADO ====================

  /**
   * Retorna o estado operacional atual do mercado.
   * @returns {Promise<object | null>}
   */
  async getMarketState() {
    const state = await readJson(this.paths.marketState, null);
    return state && typeof state === 'object'
      ? new DomainMarketState(state)
      : null;
  }

  /**
   * Persiste o estado operacional do mercado.
   * @param {object} stateData
   * @returns {Promise<void>}
   */
  async updateMarketState(stateData) {
    await writeJson(
      this.paths.marketState,
      new DomainMarketState(stateData),
      validators.marketState,
    );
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
      writes.push(writeJson(this.paths.categories, domainCollections.categories(snapshot.categories), validators.categories));
    }
    if (snapshot.accounts) {
      writes.push(writeJson(this.paths.accounts, domainCollections.accounts(snapshot.accounts), validators.accounts));
    }
    if (snapshot.assets) {
      writes.push(writeJson(this.paths.assets, domainCollections.assets(snapshot.assets), validators.assets));
    }
    if (snapshot.portfolios) {
      writes.push(writeJson(this.paths.portfolios, domainCollections.portfolios(snapshot.portfolios), validators.portfolios));
    }
    if (snapshot.orders) {
      writes.push(writeJson(this.paths.orders, domainCollections.orders(snapshot.orders), validators.orders));
    }
    if (snapshot.trades) {
      writes.push(writeJson(this.paths.trades, domainCollections.trades(snapshot.trades), validators.trades));
    }
    if (snapshot.marketHistory) {
      writes.push(writeJson(this.paths.marketHistory, domainCollections.marketHistory(snapshot.marketHistory), validators.marketHistory));
    }
    if (snapshot.marketEvents) {
      writes.push(writeJson(this.paths.marketEvents, domainCollections.marketEvents(snapshot.marketEvents), validators.marketEvents));
    }
    if (snapshot.marketState) {
      writes.push(writeJson(
        this.paths.marketState,
        domainCollections.marketState(snapshot.marketState),
        validators.marketState,
      ));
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
    await Promise.all(collections.map(([name, validator]) => writeJson(
      this.paths[name],
      domainCollections[name]?.(snapshot[name]) || snapshot[name],
      validator,
    )));
    if (snapshot.categories && validators.categories(snapshot.categories)) {
      await writeJson(
        this.paths.categories,
        domainCollections.categories(snapshot.categories),
        validators.categories,
      );
    } else {
      await this.getCategories();
    }
  }
}

export const marketRepository = new MarketRepository();

