import { readFile, mkdir, copyFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  DEFAULT_ASSET_ID,
  DEFAULT_ASSET_NAME,
  DEFAULT_ASSET_SYMBOL,
  DEFAULT_ASSET_CATEGORY_SLUG,
  DEFAULT_CATEGORIES,
} from '../data/marketRepository.js';
import { readJson, writeJson } from '../data/atomicJsonStore.js';
import { roundMoney, roundAsset } from '../utils/money.js';
import { account as DomainAccount } from '../../domain/account.js';
import { asset as DomainAsset } from '../../domain/asset.js';
import { category as DomainCategory } from '../../domain/category.js';
import { event as MarketEvent } from '../../domain/marketEvent.js';
import { history as MarketHistory } from '../../domain/marketHistory.js';
import { marketState as DomainMarketState } from '../../domain/marketState.js';
import { order as DomainOrder } from '../../domain/order.js';
import { portifolio as DomainPortfolio } from '../../domain/portifolio.js';
import { position as DomainPosition } from '../../domain/positions.js';
import { trade as DomainTrade } from '../../domain/trade.js';

const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

/**
 * Executa a migração do estado legado monolítico para a estrutura modular de 8 arquivos JSON.
 * @param {object} [options]
 * @param {string} [options.sourceFile]
 * @param {string} [options.dataDir]
 * @param {boolean} [options.dryRun]
 * @returns {Promise<object>}
 */
export async function runMigration(options = {}) {
  const dataDir = options.dataDir || DATA_DIR;
  const sourcePath = options.sourceFile || path.join(dataDir, 'market-state.json');
  const backupDir = path.join(dataDir, 'backups');

  // 1. Carrega dados de origem
  let rawSource;
  try {
    rawSource = await readFile(sourcePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      // Se market-state.json não existir, tenta backup
      const backupPath = path.join(backupDir, 'market-state.pre-migration.json');
      rawSource = await readFile(backupPath, 'utf8');
    } else {
      throw error;
    }
  }

  const legacyState = JSON.parse(rawSource);
  if (!legacyState || typeof legacyState !== 'object') {
    throw new Error('Estado de origem inválido: deve ser um objeto JSON.');
  }

  // Se já estiver migrado (market-state modular não possui campo accounts na raiz)
  const isAlreadyModular = !Array.isArray(legacyState.accounts)
    && Number.isFinite(legacyState.currentPrice)
    && typeof legacyState.assetId === 'string';

  if (isAlreadyModular) {
    const existingCategories = await readJson(path.join(dataDir, 'categories.json'), []);
    if (!Array.isArray(existingCategories) || existingCategories.length === 0) {
      const now = new Date().toISOString();
      const categoriesModular = DEFAULT_CATEGORIES.map((category) => new DomainCategory({
        ...category,
        createdAt: now,
        updatedAt: now,
      }));
      await writeJson(path.join(dataDir, 'categories.json'), categoriesModular);
    }
    const existingAssets = await readJson(path.join(dataDir, 'assets.json'), []);
    if (Array.isArray(existingAssets) && existingAssets.length > 0) {
      const enrichedAssets = existingAssets.map((asset) => new DomainAsset({
        ...asset,
        description: asset.description || (asset.assetId === DEFAULT_ASSET_ID
          ? 'Ativo fictício operacional usado pelo simulador de mercado.'
          : ''),
        categorySlug: asset.categorySlug || DEFAULT_ASSET_CATEGORY_SLUG,
        assetType: asset.assetType || 'simulated',
        quoteCurrency: asset.quoteCurrency || 'USD',
        dataSource: asset.dataSource || 'simulated',
        operationalStatus: asset.operationalStatus || 'active',
        createdAt: asset.createdAt || asset.updatedAt || new Date().toISOString(),
        updatedAt: asset.updatedAt || new Date().toISOString(),
      }));
      await writeJson(path.join(dataDir, 'assets.json'), enrichedAssets);
    }
    return {
      migrated: false,
      message: 'O banco de dados já está na estrutura modular.',
    };
  }

  // 2. Garante backup pré-migração
  await mkdir(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const preMigrationBackupPath = path.join(backupDir, `market-state.pre-migration-${timestamp}.json`);
  const fixedBackupPath = path.join(backupDir, 'market-state.pre-migration.json');

  await writeJson(preMigrationBackupPath, legacyState);
  try {
    await access(fixedBackupPath);
  } catch {
    await writeJson(fixedBackupPath, legacyState);
  }

  // 3. Processamento de Histórico de Preços
  const historyList = Array.isArray(legacyState.marketHistory) ? legacyState.marketHistory : [];
  const validHistory = historyList
    .filter((tick) => Number.isInteger(tick.sequence) && Number.isFinite(tick.price) && tick.price > 0)
    .sort((a, b) => a.sequence - b.sequence);

  const lastTick = validHistory[validHistory.length - 1] || new MarketHistory({
    assetId: DEFAULT_ASSET_ID,
    sequence: 0,
    price: 100,
    updatedAt: new Date().toISOString(),
  });

  const marketHistoryModular = validHistory.map((tick) => new MarketHistory({
    assetId: DEFAULT_ASSET_ID,
    sequence: tick.sequence,
    price: roundMoney(tick.price),
    updatedAt: tick.updatedAt,
  }));

  // 4. Processamento do Ativo Único
  const assetsModular = [
    new DomainAsset({
      assetId: DEFAULT_ASSET_ID,
      symbol: DEFAULT_ASSET_SYMBOL,
      name: DEFAULT_ASSET_NAME,
      description: 'Ativo fictício operacional usado pelo simulador de mercado.',
      categorySlug: 'stocks',
      assetType: 'simulated',
      quoteCurrency: 'USD',
      dataSource: 'simulated',
      operationalStatus: 'active',
      currentPrice: roundMoney(lastTick.price),
      createdAt: lastTick.updatedAt,
      updatedAt: lastTick.updatedAt,
    }),
  ];

  const now = new Date().toISOString();
  const categoriesModular = DEFAULT_CATEGORIES.map((category) => new DomainCategory({
    ...category,
    createdAt: now,
    updatedAt: now,
  }));

  // 5. Coleta e consolidação de Negociações (Trades) e Ordens
  // Mapeia todas as transações das contas e de recentTrades evitando duplicação
  const tradesMap = new Map();

  const registerTrade = (raw) => {
    if (!raw) return;
    const id = raw.id || raw.tradeId || raw.orderId;
    if (!id || tradesMap.has(id)) return;

    const side = raw.side || raw.type;
    const quantity = roundAsset(raw.amount ?? raw.quantity ?? 0);
    const price = roundMoney(raw.price ?? 0);
    const total = roundMoney(raw.total ?? (quantity * price));
    const impactPercent = Number(Number(raw.impactPercent || 0).toFixed(4));
    const createdAt = raw.timestamp || raw.createdAt || new Date().toISOString();

    tradesMap.set(id, new DomainTrade({
      tradeId: id,
      orderId: id,
      accountId: raw.accountId,
      username: raw.username,
      assetId: DEFAULT_ASSET_ID,
      side,
      quantity,
      price,
      total,
      impactPercent,
      createdAt,
      updatedAt: createdAt,
    }));
  };

  // Coleta das contas
  const rawAccounts = Array.isArray(legacyState.accounts) ? legacyState.accounts : [];
  for (const acc of rawAccounts) {
    if (Array.isArray(acc.history)) {
      for (const item of acc.history) {
        registerTrade({ ...item, accountId: acc.accountId, username: acc.username });
      }
    }
  }

  // Coleta de recentTrades
  const rawRecentTrades = Array.isArray(legacyState.recentTrades) ? legacyState.recentTrades : [];
  for (const item of rawRecentTrades) {
    registerTrade(item);
  }

  // Ordena trades por data decrescente
  const tradesModular = [...tradesMap.values()].sort((a, b) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  // Gera orders.json a partir dos trades registrados
  const ordersModular = tradesModular.map((t) => new DomainOrder({
    orderId: t.orderId,
    accountId: t.accountId,
    assetId: t.assetId,
    side: t.side,
    quantity: t.quantity,
    price: t.price,
    limitPrice: null,
    total: t.total,
    impactPercent: t.impactPercent,
    status: 'FILLED',
    createdAt: t.createdAt,
    updatedAt: t.createdAt,
  }));

  // 6. Processamento de Contas e Portfólios
  const accountsModular = [];
  const portfoliosModular = [];

  for (const acc of rawAccounts) {
    const accountId = acc.accountId;
    const username = typeof acc.username === 'string' && acc.username.trim()
      ? acc.username.trim()
      : accountId;
    const balance = roundMoney(acc.balance ?? 0);
    const assetBalance = roundAsset(acc.assetBalance ?? 0);

    // Calcula preço médio ponderado a partir dos trades de compra da conta
    const accountBuys = tradesModular.filter((t) => t.accountId === accountId && t.side === 'BUY');
    const totalBuyCost = accountBuys.reduce((sum, t) => sum + t.total, 0);
    const totalBuyQuantity = accountBuys.reduce((sum, t) => sum + t.quantity, 0);
    const averagePrice = totalBuyQuantity > 0 ? roundMoney(totalBuyCost / totalBuyQuantity) : 0;

    const lastAccountTrade = tradesModular.find((t) => t.accountId === accountId);
    const updatedAt = lastAccountTrade?.createdAt || acc.createdAt || new Date().toISOString();

    accountsModular.push(new DomainAccount({
      accountId,
      username,
      keyHash: acc.keyHash,
      isAdmin: acc.isAdmin === true,
      isSystemAdmin: acc.isSystemAdmin === true,
      balance,
      watchedAssetIds: Array.isArray(acc.watchedAssetIds)
        ? acc.watchedAssetIds
        : [DEFAULT_ASSET_ID],
      favoriteAssetIds: Array.isArray(acc.favoriteAssetIds)
        ? acc.favoriteAssetIds
        : [DEFAULT_ASSET_ID],
      createdAt: acc.createdAt || new Date().toISOString(),
      updatedAt,
    }));

    portfoliosModular.push(new DomainPortfolio({
      accountId,
      assetId: DEFAULT_ASSET_ID,
      quantity: assetBalance,
      averagePrice,
      positions: Array.isArray(acc.positions)
        ? acc.positions.map((position) => new DomainPosition(position))
        : [],
      updatedAt,
    }));
  }

  // 7. Processamento de Eventos de Mercado
  const marketEventsModular = [];
  if (legacyState.latestMarketEvent && typeof legacyState.latestMarketEvent === 'object') {
    const ev = legacyState.latestMarketEvent;
    marketEventsModular.push(new MarketEvent({
      eventId: randomUUID(),
      assetId: DEFAULT_ASSET_ID,
      category: ev.category || 'Geral',
      title: ev.title || 'Evento inicial',
      description: ev.description || '',
      impactPercent: Number(Number(ev.impactPercent || 0).toFixed(4)),
      occurredAt: ev.occurredAt || new Date().toISOString(),
    }));
  }

  // 8. Processamento do Estado Operacional do Mercado
  const marketStateModular = new DomainMarketState({
    assetId: DEFAULT_ASSET_ID,
    currentPrice: roundMoney(lastTick.price),
    sequence: lastTick.sequence,
    totalVolume: roundMoney(legacyState.totalVolume ?? 0),
    buyVolume: roundMoney(legacyState.buyVolume ?? 0),
    sellVolume: roundMoney(legacyState.sellVolume ?? 0),
    latestMarketEvent: legacyState.latestMarketEvent || null,
    nextMarketEventAt: legacyState.nextMarketEventAt || null,
    updatedAt: lastTick.updatedAt,
  });

  // 9. Auditoria e Reconciliação
  const audit = {
    accountsCount: accountsModular.length,
    assetsCount: assetsModular.length,
    portfoliosCount: portfoliosModular.length,
    ordersCount: ordersModular.length,
    tradesCount: tradesModular.length,
    historyTicksCount: marketHistoryModular.length,
    eventsCount: marketEventsModular.length,
    totalCashBalance: roundMoney(accountsModular.reduce((acc, a) => acc + a.balance, 0)),
    totalAssetBalance: roundAsset(portfoliosModular.reduce((acc, p) => acc + p.quantity, 0)),
    originalTotalCash: roundMoney(rawAccounts.reduce((acc, a) => acc + (a.balance ?? 0), 0)),
    originalTotalAsset: roundAsset(rawAccounts.reduce((acc, a) => acc + (a.assetBalance ?? 0), 0)),
    totalVolume: marketStateModular.totalVolume,
    buyVolume: marketStateModular.buyVolume,
    sellVolume: marketStateModular.sellVolume,
  };

  if (audit.totalCashBalance !== audit.originalTotalCash) {
    throw new Error(`Divergência financeira em saldo caixa: migrado ${audit.totalCashBalance} != original ${audit.originalTotalCash}`);
  }
  if (audit.totalAssetBalance !== audit.originalTotalAsset) {
    throw new Error(`Divergência financeira em quantidade de ativos: migrado ${audit.totalAssetBalance} != original ${audit.originalTotalAsset}`);
  }

  if (options.dryRun) {
    return { migrated: true, dryRun: true, audit };
  }

  // 10. Gravação Atômica nos 8 Arquivos
  await writeJson(path.join(dataDir, 'categories.json'), categoriesModular);
  await writeJson(path.join(dataDir, 'accounts.json'), accountsModular);
  await writeJson(path.join(dataDir, 'assets.json'), assetsModular);
  await writeJson(path.join(dataDir, 'portfolios.json'), portfoliosModular);
  await writeJson(path.join(dataDir, 'orders.json'), ordersModular);
  await writeJson(path.join(dataDir, 'trades.json'), tradesModular);
  await writeJson(path.join(dataDir, 'market-history.json'), marketHistoryModular);
  await writeJson(path.join(dataDir, 'market-events.json'), marketEventsModular);
  await writeJson(path.join(dataDir, 'market-state.json'), marketStateModular);

  return {
    migrated: true,
    backupFile: preMigrationBackupPath,
    audit,
  };
}

// Execução via linha de comando
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runMigration()
    .then((result) => {
      console.log('Migração concluída com sucesso!');
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((error) => {
      console.error('Falha na migração:', error);
      process.exitCode = 1;
    });
}

