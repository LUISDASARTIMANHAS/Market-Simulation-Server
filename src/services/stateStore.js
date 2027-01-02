import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { access } from 'node:fs/promises';
import {
  MarketRepository,
  DEFAULT_ASSET_CATEGORY_SLUG,
  DEFAULT_ASSET_ID,
  DEFAULT_ASSET_NAME,
  DEFAULT_ASSET_SYMBOL,
} from '../data/marketRepository.js';
import { runMigration } from '../scripts/migrateDatabase.js';
import { roundMoney, roundAsset } from '../utils/money.js';
import { logger } from '../utils/logger.js';
import { account as DomainAccount } from '../../domain/account.js';
import { asset as DomainAsset } from '../../domain/asset.js';
import { event as MarketEvent } from '../../domain/marketEvent.js';
import { history as MarketHistory } from '../../domain/marketHistory.js';
import { marketState as DomainMarketState } from '../../domain/marketState.js';
import { order as DomainOrder } from '../../domain/order.js';
import { portifolio as DomainPortfolio } from '../../domain/portifolio.js';
import { position as DomainPosition } from '../../domain/positions.js';
import { trade as DomainTrade } from '../../domain/trade.js';

const DEFAULT_STATE_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../data/market-state.json'
);
const LEGACY_STATE_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../data/market-state.json'
);

/**
 * Persiste e restaura o estado do mercado através da camada central MarketRepository,
 * garantindo compatibilidade com o formato agregado em memória e arquivos modulares em disco.
 */
export class JsonStateStore {
  constructor(filePath = process.env.MARKET_STATE_FILE || DEFAULT_STATE_FILE, options = {}) {
    this.filePath = filePath;
    this.dataDir = process.env.MARKET_DATA_DIR
      ? path.resolve(process.env.MARKET_DATA_DIR)
      : path.dirname(filePath);
    this.legacyFilePath = process.env.MARKET_STATE_FILE ? null : LEGACY_STATE_FILE;
    this.repository = new MarketRepository(this.dataDir);
    this.state = {};
    this.role = options.role ?? null;
  }

  setRole(role) {
    this.role = role;
  }

  /**
   * Carrega o estado persistido do mercado a partir dos arquivos modulares.
   * Executa auto-migração se apenas a estrutura legada monolítica existir.
   * @returns {Promise<Record<string, unknown>>}
   */
  async load() {
    const accountsFile = path.join(this.dataDir, 'accounts.json');

    let modularExists = false;
    try {
      await access(accountsFile);
      modularExists = true;
    } catch {
      modularExists = false;
    }

    // Se a estrutura modular ainda não existir, tenta auto-migrar
    if (!modularExists) {
      let legacyExists = false;
      try {
        await access(this.filePath);
        legacyExists = true;
      } catch {
        if (this.legacyFilePath) {
          try {
            await access(this.legacyFilePath);
            legacyExists = true;
          } catch {}
        }
      }

      if (legacyExists) {
        try {
          const migrationSource = this.legacyFilePath && this.filePath === DEFAULT_STATE_FILE
            ? this.legacyFilePath
            : this.filePath;
          logger.info('state.migrating_to_modular', { source: migrationSource });
          await runMigration({ sourceFile: migrationSource, dataDir: this.dataDir });
        } catch (migrationError) {
          logger.error('state.migration_failed', { message: migrationError.message });
          throw migrationError;
        }
      }
    }

    // Carrega o estado através do repositório
    try {
      const fullState = await this.repository.loadFullMarketState();
      const categoriesList = fullState.categories || [];
      const accountsList = fullState.accounts || [];
      const portfoliosList = fullState.portfolios || [];
      const tradesList = fullState.trades || [];
      const historyList = fullState.marketHistory || [];
      const eventsList = fullState.marketEvents || [];
      const marketState = fullState.marketState || {};

      // Combina contas com suas posições em portfolios e históricos de trades
      const accounts = accountsList.map((acc) => {
        const portfolio = portfoliosList.find((p) => p.accountId === acc.accountId && p.assetId === DEFAULT_ASSET_ID);
        const positionsByAsset = Object.fromEntries(
          portfoliosList
            .filter((position) => position.accountId === acc.accountId && position.assetId !== DEFAULT_ASSET_ID)
            .map((position) => [
              position.assetId,
              new DomainPortfolio({
                accountId: acc.accountId,
                assetId: position.assetId,
                quantity: position.quantity,
                averagePrice: position.averagePrice,
                realizedProfit: position.realizedProfit || 0,
                positions: Array.isArray(position.positions)
                  ? position.positions.map((lot) => new DomainPosition(lot))
                  : [],
              }),
            ]),
        );
        const accountTrades = tradesList
          .filter((t) => t.accountId === acc.accountId)
          .slice(0, 100)
          .map((t) => new DomainOrder({
            id: t.tradeId || t.orderId,
            orderId: t.orderId || t.tradeId,
            timestamp: t.createdAt,
            type: t.side,
            side: t.side,
            assetId: t.assetId || DEFAULT_ASSET_ID,
            price: t.price,
            amount: t.quantity,
            quantity: t.quantity,
            total: t.total,
            impactPercent: t.impactPercent,
            accountId: t.accountId,
            username: t.username,
            createdAt: t.createdAt,
            updatedAt: t.createdAt,
          }));

        return new DomainAccount({
          accountId: acc.accountId,
          username: acc.username,
          keyHash: acc.keyHash,
          isAdmin: acc.isAdmin === true,
          isSystemAdmin: acc.isSystemAdmin === true,
          balance: acc.balance,
          assetBalance: portfolio ? portfolio.quantity : 0,
          averagePrice: portfolio ? portfolio.averagePrice : 0,
          positions: Array.isArray(portfolio?.positions)
            ? portfolio.positions.map((position) => new DomainPosition(position))
            : [],
          positionsByAsset,
          watchedAssetIds: Array.isArray(acc.watchedAssetIds) ? acc.watchedAssetIds : ["SIM"],
          favoriteAssetIds: Array.isArray(acc.favoriteAssetIds) ? acc.favoriteAssetIds : ["SIM"],
          history: accountTrades,
          createdAt: acc.createdAt,
          updatedAt: acc.updatedAt,
        });
      });

      const recentTrades = tradesList.slice(0, 50).map((t) => ({
        id: t.tradeId || t.orderId,
        assetId: t.assetId || DEFAULT_ASSET_ID,
        side: t.side,
        price: t.price,
        amount: t.quantity,
        total: t.total,
        impactPercent: t.impactPercent,
        accountId: t.accountId,
        username: t.username,
        timestamp: t.createdAt,
      }));

      const aggregatedState = {
        categories: categoriesList,
        assets: fullState.assets || [],
        marketHistory: historyList.map((h) => new MarketHistory({
          assetId: h.assetId || DEFAULT_ASSET_ID,
          sequence: h.sequence,
          price: h.price,
          updatedAt: h.updatedAt,
        })),
        accounts,
        recentTrades,
        totalVolume: marketState.totalVolume ?? 0,
        buyVolume: marketState.buyVolume ?? 0,
        sellVolume: marketState.sellVolume ?? 0,
        latestMarketEvent: marketState.latestMarketEvent ?? null,
        nextMarketEventAt: marketState.nextMarketEventAt ?? null,
        marketEvents: eventsList.map((e) => new MarketEvent({
          eventId: e.eventId,
          assetId: e.assetId || DEFAULT_ASSET_ID,
          category: e.category,
          title: e.title,
          description: e.description,
          impactPercent: e.impactPercent,
          occurredAt: e.occurredAt,
        })),
        syncRevision: Number.isInteger(marketState.syncRevision) ? marketState.syncRevision : 0,
      };

      this.state = aggregatedState;
      logger.info('state.loaded_modular', { dataDir: this.dataDir });
      return { ...aggregatedState };
    } catch (error) {
      logger.error('state.load_modular_failed', { dataDir: this.dataDir, message: error.message });
      throw error;
    }
  }

  /**
   * Grava cópia consistente do estado distribuindo entre os arquivos modulares via repositório.
   * @param {Record<string, unknown>} updates
   * @returns {Promise<void>}
   */
  async save(updates) {
    this.state = { ...this.state, ...updates };
    const effectiveRole = this.role ?? process.env.MARKET_SYNC_ROLE;
    this.state.syncRevision = effectiveRole === 'master'
      ? (Number.isInteger(this.state.syncRevision) ? this.state.syncRevision : 0) + 1
      : (Number.isInteger(this.state.syncRevision) ? this.state.syncRevision : 0);

    const accounts = Array.isArray(this.state.accounts) ? this.state.accounts : [];
    const history = Array.isArray(this.state.marketHistory) ? this.state.marketHistory : [];
    const currentPrice = history.length > 0 ? history[history.length - 1].price : 100;
    const currentSequence = history.length > 0 ? history[history.length - 1].sequence : 0;
    const currentUpdatedAt = history.length > 0 ? history[history.length - 1].updatedAt : new Date().toISOString();

    // 1. Prepara accounts.json
    const accountsData = accounts.map((acc) => new DomainAccount({
      accountId: acc.accountId,
      username: acc.username,
      keyHash: acc.keyHash,
      isAdmin: acc.isAdmin === true,
      isSystemAdmin: acc.isSystemAdmin === true,
      balance: roundMoney(acc.balance),
      watchedAssetIds: Array.isArray(acc.watchedAssetIds) ? acc.watchedAssetIds : ["SIM"],
      favoriteAssetIds: Array.isArray(acc.favoriteAssetIds) ? acc.favoriteAssetIds : ["SIM"],
      createdAt: acc.createdAt || new Date().toISOString(),
      updatedAt: acc.updatedAt || new Date().toISOString(),
    }));

    // 2. Prepara portfolios.json
    const portfoliosData = [];
    for (const acc of accounts) {
      portfoliosData.push(new DomainPortfolio({
        accountId: acc.accountId,
        assetId: DEFAULT_ASSET_ID,
        quantity: roundAsset(acc.assetBalance),
        averagePrice: roundMoney(acc.averagePrice || 0),
        positions: Array.isArray(acc.positions)
          ? acc.positions.map((position) => new DomainPosition(position))
          : [],
        realizedProfit: 0,
        updatedAt: acc.updatedAt || new Date().toISOString(),
      }));
      for (const [assetId, position] of Object.entries(acc.positionsByAsset || {})) {
        if (assetId === DEFAULT_ASSET_ID) continue;
        portfoliosData.push(new DomainPortfolio({
          accountId: acc.accountId,
          assetId,
          quantity: roundAsset(position.quantity || 0),
          averagePrice: roundMoney(position.averagePrice || 0),
          positions: Array.isArray(position.positions)
            ? position.positions.map((lot) => new DomainPosition(lot))
            : [],
          realizedProfit: roundMoney(position.realizedProfit || 0),
          updatedAt: acc.updatedAt || new Date().toISOString(),
        }));
      }
    }

    // 3. Prepara assets.json
    const storedAssets = await this.repository.getAssets();
    const currentSimulatedAsset = storedAssets.find((asset) => asset.assetId === DEFAULT_ASSET_ID);
    const assetsData = [
      new DomainAsset({
        assetId: DEFAULT_ASSET_ID,
        symbol: DEFAULT_ASSET_SYMBOL,
        name: DEFAULT_ASSET_NAME,
        description: 'Ativo fictício operacional usado pelo simulador de mercado.',
        categorySlug: DEFAULT_ASSET_CATEGORY_SLUG,
        assetType: 'simulated',
        quoteCurrency: 'USD',
        dataSource: 'simulated',
        operationalStatus: 'active',
        currentPrice: roundMoney(currentPrice),
        createdAt: currentSimulatedAsset?.createdAt
          || currentUpdatedAt,
        updatedAt: currentUpdatedAt,
      }),
      ...storedAssets.filter((asset) => asset.assetId !== DEFAULT_ASSET_ID),
    ];

    // 4. Prepara trades.json e orders.json
    // O recentTrades contém as negociações recentes
    // Para manter integridade histórica acumulada, buscamos trades existentes e mesclamos os novos
    const activeAccountIds = new Set(accounts.map((account) => account.accountId));
    const existingTrades = (await this.repository.getTrades())
      .filter((trade) => activeAccountIds.has(trade.accountId));
    const tradesMap = new Map();
    for (const t of existingTrades) {
      tradesMap.set(t.tradeId, t);
    }

    if (Array.isArray(this.state.recentTrades)) {
      for (const t of this.state.recentTrades) {
        const id = t.id || t.tradeId;
        if (!tradesMap.has(id)) {
          tradesMap.set(id, new DomainTrade({
            tradeId: id,
            orderId: id,
            accountId: t.accountId,
            username: t.username,
            assetId: DEFAULT_ASSET_ID,
            side: t.side || t.type,
            quantity: roundAsset(t.amount ?? t.quantity),
            price: roundMoney(t.price),
            total: roundMoney(t.total),
            impactPercent: Number(Number(t.impactPercent || 0).toFixed(4)),
            createdAt: t.timestamp || t.createdAt || new Date().toISOString(),
            updatedAt: t.timestamp || t.createdAt || new Date().toISOString(),
          }));
        }
      }
    }

    const tradesData = [...tradesMap.values()].sort((a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );

    const ordersMap = new Map(
      (await this.repository.getOrders())
        .filter((order) => activeAccountIds.has(order.accountId))
        .map((order) => [order.orderId, order]),
    );
    for (const trade of tradesData) {
      if (!ordersMap.has(trade.orderId)) {
        ordersMap.set(trade.orderId, new DomainOrder({
          orderId: trade.orderId,
          accountId: trade.accountId,
          assetId: trade.assetId,
          side: trade.side,
          quantity: trade.quantity,
          price: trade.price,
          limitPrice: null,
          total: trade.total,
          impactPercent: trade.impactPercent,
          status: 'FILLED',
          createdAt: trade.createdAt,
          updatedAt: trade.createdAt,
        }));
      }
    }
    const ordersData = [...ordersMap.values()].sort((left, right) =>
      Date.parse(right.createdAt) - Date.parse(left.createdAt)
    );

    // 5. Prepara market-history.json
    const marketHistoryData = history.map((tick) => new MarketHistory({
      assetId: DEFAULT_ASSET_ID,
      sequence: tick.sequence,
      price: roundMoney(tick.price),
      updatedAt: tick.updatedAt,
    }));

    // 6. Prepara market-events.json
    const existingEvents = await this.repository.getMarketEvents(Infinity);
    const eventsMap = new Map();

    for (const e of existingEvents) {
      const key = e.eventId || `${e.title}_${e.occurredAt}`;
      eventsMap.set(key, e);
    }

    if (Array.isArray(this.state.marketEvents)) {
      for (const e of this.state.marketEvents) {
        const key = e.eventId || `${e.title}_${e.occurredAt}`;
        if (!eventsMap.has(key)) {
          eventsMap.set(key, new MarketEvent({
            eventId: e.eventId || `ev-${Date.now()}`,
            assetId: DEFAULT_ASSET_ID,
            category: e.category || 'Geral',
            title: e.title,
            description: e.description || '',
            impactPercent: Number(Number(e.impactPercent || 0).toFixed(4)),
            occurredAt: e.occurredAt || new Date().toISOString(),
          }));
        }
      }
    }

    if (this.state.latestMarketEvent && typeof this.state.latestMarketEvent === 'object') {
      const latest = this.state.latestMarketEvent;
      const key = latest.eventId || `${latest.title}_${latest.occurredAt}`;
      if (!eventsMap.has(key)) {
        eventsMap.set(key, new MarketEvent({
          eventId: latest.eventId || `ev-${Date.now()}`,
          assetId: DEFAULT_ASSET_ID,
          category: latest.category || 'Geral',
          title: latest.title,
          description: latest.description || '',
          impactPercent: Number(Number(latest.impactPercent || 0).toFixed(4)),
          occurredAt: latest.occurredAt || new Date().toISOString(),
        }));
      }
    }

    const eventsData = [...eventsMap.values()].sort((a, b) =>
      Date.parse(b.occurredAt) - Date.parse(a.occurredAt)
    );

    // 7. Prepara market-state.json
    const marketStateData = new DomainMarketState({
      assetId: DEFAULT_ASSET_ID,
      currentPrice: roundMoney(currentPrice),
      sequence: currentSequence,
      totalVolume: roundMoney(this.state.totalVolume ?? 0),
      buyVolume: roundMoney(this.state.buyVolume ?? 0),
      sellVolume: roundMoney(this.state.sellVolume ?? 0),
      latestMarketEvent: this.state.latestMarketEvent || null,
      nextMarketEventAt: this.state.nextMarketEventAt || null,
      syncRevision: this.state.syncRevision,
      updatedAt: currentUpdatedAt,
    });

    // Persiste o estado e cada historico de ativo sem substituir os demais.
    await this.repository.saveFullSnapshot({
      accounts: accountsData,
      portfolios: portfoliosData,
      assets: assetsData,
      orders: ordersData,
      trades: tradesData,
      marketEvents: eventsData,
      marketState: marketStateData,
    });
    await this.repository.saveAssetMarketHistory(DEFAULT_ASSET_ID, marketHistoryData);
  }
}

export const marketStateStore = new JsonStateStore();
