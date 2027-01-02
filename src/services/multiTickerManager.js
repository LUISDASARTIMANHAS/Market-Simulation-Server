import { randomUUID } from 'node:crypto';
import { marketRepository } from '../data/marketRepository.js';
import { computeMarketIndicators } from '../utils/marketIndicators.js';
import { logger } from '../utils/logger.js';
import { asset as DomainAsset } from '../../domain/asset.js';
import { history as MarketHistory } from '../../domain/marketHistory.js';
import {
  ExternalPriceProvider,
  PRICE_PROVIDER_TYPES,
  SimulatedPriceProvider,
  UnavailablePriceProvider,
} from './priceProviders.js';

export class TickerContext {
  constructor(asset, provider, intervalMs = 2000, repository = marketRepository) {
    this.assetId = asset.assetId;
    this.asset = new DomainAsset(asset);
    this.provider = provider;
    this.providerType = provider.getType();
    this.intervalMs = intervalMs;
    this.repository = repository;
    this.interval = null;
    this.state = this.providerType === PRICE_PROVIDER_TYPES.UNAVAILABLE ? 'unavailable' : 'paused';
    this.history = [];
    this.strategies = [];
    this.logs = [];
    this.metrics = {
      updateCount: 0,
      errorCount: 0,
      lastUpdateAt: null,
      startedAt: null,
      uptimeMs: 0,
    };
    this.operationQueue = Promise.resolve();
  }

  enqueue(operation) {
    const result = this.operationQueue.then(operation);
    this.operationQueue = result.catch(() => {});
    return result;
  }

  recordLog(level, message, details = {}) {
    const entry = {
      logId: randomUUID(),
      level,
      message,
      occurredAt: new Date().toISOString(),
      ...details,
    };
    this.logs.unshift(entry);
    this.logs = this.logs.slice(0, 100);
  }

  get status() {
    const current = this.history.at(-1) || new MarketHistory({
      assetId: this.assetId,
      sequence: 0,
      price: this.asset.currentPrice,
      updatedAt: this.asset.updatedAt,
    });
    const uptimeMs = this.metrics.startedAt && this.state === 'active'
      ? Date.now() - this.metrics.startedAt
      : this.metrics.uptimeMs;
    return {
      assetId: this.assetId,
      symbol: this.asset.symbol,
      name: this.asset.name,
      state: this.state,
      providerType: this.providerType,
      currentPrice: current.price,
      sequence: current.sequence,
      updatedAt: current.updatedAt,
      history: this.history.map((tick) => ({ ...tick })),
      indicators: computeMarketIndicators(this.history, { total: 0, buys: 0, sells: 0 }, 30),
      strategies: this.strategies.map((strategy) => ({ ...strategy })),
      operations: [],
      logs: this.logs.map((log) => ({ ...log })),
      metrics: { ...this.metrics, uptimeMs },
    };
  }

  async updateOnce(repository) {
    if (this.state !== 'active') return false;
    try {
      const result = await this.provider.update(this);
      if (!result || !result.tick) return false;
      const tick = new MarketHistory({
        assetId: this.assetId,
        sequence: Number(result.tick.sequence),
        price: Number(result.tick.price),
        updatedAt: result.tick.updatedAt || new Date().toISOString(),
      });
      if (!Number.isInteger(tick.sequence) || !Number.isFinite(tick.price) || tick.price <= 0) {
        throw new Error('Preço inválido retornado pelo provedor.');
      }
      this.history.push(tick);
      this.history = this.history.slice(-50);
      this.asset.currentPrice = tick.price;
      this.asset.updatedAt = tick.updatedAt;
      this.metrics.updateCount += 1;
      this.metrics.lastUpdateAt = tick.updatedAt;
      await repository.appendAssetMarketHistory(this.assetId, this.history);
      await repository.updateAssetPrice(this.assetId, tick.price, tick.updatedAt);
      this.recordLog('info', 'Preço atualizado', { sequence: tick.sequence, price: tick.price });
      return true;
    } catch (error) {
      this.metrics.errorCount += 1;
      this.recordLog('error', 'Falha na atualização de preço', { message: error.message });
      logger.error('ticker.update_failed', {
        assetId: this.assetId,
        message: error.message,
      });
      return false;
    }
  }

  start() {
    if (this.providerType === PRICE_PROVIDER_TYPES.UNAVAILABLE) {
      this.state = 'unavailable';
      this.recordLog('warn', 'Ticker indisponível: provedor não configurado');
      return false;
    }
    if (this.interval) return false;
    this.state = 'active';
    this.metrics.startedAt = Date.now();
    this.interval = setInterval(() => {
      this.enqueue(() => this.updateOnce(this.repository)).catch((error) => {
        this.metrics.errorCount += 1;
        this.recordLog('error', 'Erro interno do contexto', { message: error.message });
      });
    }, this.intervalMs);
    this.recordLog('info', 'Ticker iniciado');
    return true;
  }

  pause() {
    if (!this.interval) return false;
    clearInterval(this.interval);
    this.interval = null;
    this.metrics.uptimeMs = this.metrics.startedAt
      ? this.metrics.uptimeMs + (Date.now() - this.metrics.startedAt)
      : this.metrics.uptimeMs;
    this.state = 'paused';
    this.recordLog('info', 'Ticker pausado');
    return true;
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    this.state = 'stopped';
    if (this.metrics.startedAt) {
      this.metrics.uptimeMs += Date.now() - this.metrics.startedAt;
      this.metrics.startedAt = null;
    }
    this.recordLog('info', 'Ticker encerrado');
  }

  restart() {
    this.stop();
    return this.start();
  }
}

export class MultiTickerManager {
  constructor({ repository = marketRepository, simulator = null, externalProviders = new Map() } = {}) {
    this.repository = repository;
    this.simulator = simulator;
    this.externalProviders = externalProviders;
    this.contexts = new Map();
  }

  registerExternalProvider(assetId, provider) {
    if (!assetId || !provider || typeof provider.update !== 'function') {
      throw new Error('Provedor externo inválido.');
    }
    this.externalProviders.set(assetId, provider);
  }

  async initialize() {
    const assets = await this.repository.getAssets();
    for (const asset of assets) {
      await this.initializeTicker(asset);
    }
  }

  async initializeTicker(assetOrId) {
    const asset = typeof assetOrId === 'string'
      ? await this.repository.getAsset(assetOrId)
      : assetOrId;
    if (!asset) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    if (this.contexts.has(asset.assetId)) return false;

    let provider;
    if (asset.dataSource === 'external' || asset.providerType === 'EXTERNAL') {
      const external = this.externalProviders.get(asset.assetId);
      provider = external ? new ExternalPriceProvider(external) : new UnavailablePriceProvider();
    } else if (asset.dataSource === 'simulated' || asset.assetId === 'SIM') {
      provider = new SimulatedPriceProvider({ intervalMs: 2000 });
    } else {
      provider = new UnavailablePriceProvider();
    }

    const context = new TickerContext(asset, provider, 2000, this.repository);
    const savedHistory = await this.repository.getMarketHistory(asset.assetId, 50);
    context.history = savedHistory.map((tick) => new MarketHistory(tick));
    if (context.history.length === 0) {
      context.history.push(new MarketHistory({
        assetId: asset.assetId,
        sequence: 0,
        price: asset.currentPrice,
        updatedAt: asset.updatedAt || new Date().toISOString(),
      }));
    }
    this.contexts.set(asset.assetId, context);
    context.recordLog('info', 'Contexto operacional criado');
    if (asset.assetId !== 'SIM'
      && asset.operationalStatus === 'active'
      && context.providerType === PRICE_PROVIDER_TYPES.SIMULATED) {
      context.start();
    }
    return true;
  }

  start(assetId) {
    if (assetId === 'SIM' && this.simulator) {
      const started = this.simulator.start();
      if (started) this.contexts.get(assetId)?.recordLog('info', 'Ticker iniciado');
      return started;
    }
    const context = this.contexts.get(assetId);
    if (!context) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    return context.start();
  }

  pause(assetId) {
    if (assetId === 'SIM' && this.simulator) {
      const paused = typeof this.simulator.stop === 'function' ? this.simulator.stop() : false;
      if (paused) this.contexts.get(assetId)?.recordLog('info', 'Ticker pausado');
      return paused;
    }
    const context = this.contexts.get(assetId);
    if (!context) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    return context.pause();
  }

  restart(assetId) {
    if (assetId === 'SIM' && this.simulator) {
      this.simulator.stop();
      return this.simulator.start();
    }
    const context = this.contexts.get(assetId);
    if (!context) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    return context.restart();
  }

  stop(assetId) {
    if (assetId === 'SIM' && this.simulator) {
      return this.simulator.stop();
    }
    const context = this.contexts.get(assetId);
    if (!context) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    context.stop();
    return true;
  }

  getStatus(assetId) {
    if (assetId === 'SIM' && this.simulator) {
      const context = this.contexts.get(assetId);
      const market = this.simulator.getStatus();
      return {
        assetId: 'SIM',
        symbol: 'SIM',
        name: 'Ativo Simulado',
        state: this.simulator.interval ? 'active' : 'paused',
        providerType: PRICE_PROVIDER_TYPES.SIMULATED,
        currentPrice: market.currentPrice,
        sequence: market.sequence,
        updatedAt: market.updatedAt,
        history: market.history.map((tick) => ({ assetId: 'SIM', ...tick })),
        indicators: market.indicators,
        strategies: context?.strategies || [],
        operations: [],
        logs: context?.logs || [],
        metrics: context?.metrics || {
          updateCount: 0,
          errorCount: 0,
          lastUpdateAt: null,
          startedAt: null,
          uptimeMs: 0,
        },
      };
    }
    const context = this.contexts.get(assetId);
    if (!context) throw Object.assign(new Error('Ticker não encontrado.'), { statusCode: 404 });
    return context.status;
  }

  list() {
    return [...this.contexts.values()].map((context) => this.getStatus(context.assetId));
  }

  getMetrics() {
    const statuses = this.list();
    return {
      registered: statuses.length,
      active: statuses.filter((status) => status.state === 'active').length,
      paused: statuses.filter((status) => status.state === 'paused').length,
      unavailable: statuses.filter((status) => status.state === 'unavailable').length,
      tickers: statuses.map((status) => ({
        assetId: status.assetId,
        state: status.state,
        providerType: status.providerType,
        currentPrice: status.currentPrice,
        lastUpdateAt: status.metrics.lastUpdateAt,
        updateCount: status.metrics.updateCount,
        errorCount: status.metrics.errorCount,
        uptimeMs: status.metrics.uptimeMs,
      })),
    };
  }
}
