import path from "node:path";
import { MAX_PUBLIC_TRADES } from "../config/constants.js";
import { writeJson } from "../data/atomicJsonStore.js";
import { logger } from "../utils/logger.js";
import { account as DomainAccount } from "../../domain/account.js";
import { asset as DomainAsset } from "../../domain/asset.js";
import { event as MarketEvent } from "../../domain/marketEvent.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";
import { marketState as DomainMarketState } from "../../domain/marketState.js";
import { order as DomainOrder } from "../../domain/order.js";
import { portifolio as DomainPortfolio } from "../../domain/portifolio.js";
import { trade as DomainTrade } from "../../domain/trade.js";

/**
 * Exporta uma cópia do estado completo do mercado para backup ou auditoria.
 *
 * @param {object} repository - Repositório de persistência.
 * @returns {Promise<object>} Snapshot exportável do mercado.
 */
export const exportBackupSnapshot = async (repository) => {
	const snapshot = await repository.loadFullMarketState();

	return {
		backupVersion: 2,
		exportedAt: new Date().toISOString(),
		...snapshot,
		recentTrades: snapshot.trades
			.slice(0, MAX_PUBLIC_TRADES)
			.map((trade) => ({
				id: trade.tradeId || trade.orderId,
				side: trade.side,
				price: trade.price,
				amount: trade.quantity,
				total: trade.total,
				impactPercent: trade.impactPercent,
				accountId: trade.accountId,
				username: trade.username,
				timestamp: trade.createdAt,
			})),
		totalVolume: snapshot.marketState?.totalVolume ?? 0,
		buyVolume: snapshot.marketState?.buyVolume ?? 0,
		sellVolume: snapshot.marketState?.sellVolume ?? 0,
		latestMarketEvent: snapshot.marketState?.latestMarketEvent ?? null,
		nextMarketEventAt: snapshot.marketState?.nextMarketEventAt ?? null,
	};
};

const convertLegacyBackupToFullSnapshot = (backupData) => {
	if (
		!Array.isArray(backupData.accounts) ||
		!Array.isArray(backupData.marketHistory) ||
		backupData.marketHistory.length === 0
	) {
		throw Object.assign(
			new Error(
				"Backup incompleto. Exporte um novo backup completo antes de restaurar.",
			),
			{ statusCode: 400 },
		);
	}

	const latestTick = new MarketHistory({
		assetId: "SIM",
		...backupData.marketHistory.at(-1),
	});

	const trades = (
		Array.isArray(backupData.recentTrades) ? backupData.recentTrades : []
	).map(
		(trade) =>
			new DomainTrade({
				tradeId: trade.id || trade.tradeId,
				orderId: trade.id || trade.orderId || trade.tradeId,
				accountId: trade.accountId,
				username: trade.username,
				assetId: "SIM",
				side: trade.side || trade.type,
				quantity: trade.amount ?? trade.quantity,
				price: trade.price,
				total: trade.total,
				impactPercent: trade.impactPercent || 0,
				createdAt: trade.timestamp || trade.createdAt,
				updatedAt: trade.timestamp || trade.createdAt,
			}),
	);

	return {
		accounts: backupData.accounts.map(
			({ assetBalance, averagePrice, history, ...accountData }) =>
				new DomainAccount(accountData),
		),
		assets: [
			new DomainAsset({
				assetId: "SIM",
				symbol: "SIM",
				name: "Ativo Simulado",
				description:
					"Ativo fictício operacional usado pelo simulador de mercado.",
				categorySlug: "stocks",
				assetType: "simulated",
				quoteCurrency: "USD",
				dataSource: "simulated",
				operationalStatus: "active",
				currentPrice: latestTick.price,
				createdAt: latestTick.updatedAt,
				updatedAt: latestTick.updatedAt,
			}),
		],
		portfolios: backupData.accounts.map(
			(account) =>
				new DomainPortfolio({
					accountId: account.accountId,
					assetId: "SIM",
					quantity: account.assetBalance || 0,
					averagePrice: account.averagePrice || 0,
					updatedAt: account.updatedAt || latestTick.updatedAt,
				}),
		),
		orders: trades.map(
			(trade) =>
				new DomainOrder({
					orderId: trade.orderId,
					accountId: trade.accountId,
					assetId: trade.assetId,
					side: trade.side,
					quantity: trade.quantity,
					price: trade.price,
					limitPrice: null,
					total: trade.total,
					impactPercent: trade.impactPercent,
					status: "FILLED",
					createdAt: trade.createdAt,
					updatedAt: trade.createdAt,
				}),
		),
		trades,
		marketHistory: backupData.marketHistory.map(
			(tick) =>
				new MarketHistory({
					assetId: "SIM",
					...tick,
				}),
		),
		marketEvents: backupData.latestMarketEvent
			? [
					new MarketEvent({
						...backupData.latestMarketEvent,
						eventId:
							backupData.latestMarketEvent.eventId || `ev-${Date.now()}`,
						assetId: "SIM",
						occurredAt:
							backupData.latestMarketEvent.occurredAt || latestTick.updatedAt,
					}),
				]
			: [],
		marketState: new DomainMarketState({
			assetId: "SIM",
			currentPrice: latestTick.price,
			sequence: latestTick.sequence,
			totalVolume: backupData.totalVolume || 0,
			buyVolume: backupData.buyVolume || 0,
			sellVolume: backupData.sellVolume || 0,
			latestMarketEvent: backupData.latestMarketEvent || null,
			nextMarketEventAt: backupData.nextMarketEventAt || null,
			updatedAt: latestTick.updatedAt,
		}),
	};
};

/**
 * Restaura o estado do mercado a partir de um objeto de backup.
 *
 * @param {object} simulator - Instância do simulador.
 * @param {Record<string, any>} backupData - Conteúdo JSON do backup.
 * @returns {Promise<{ accountsCount: number, historyTicksCount: number, tradesCount: number, currentPrice: number, safetyBackupFile: string }>}
 */
export const restoreMarketBackup = async (simulator, backupData) => {
	if (
		!backupData ||
		typeof backupData !== "object" ||
		Array.isArray(backupData)
	) {
		throw Object.assign(
			new Error("Formato de backup inválido: deve ser um objeto JSON."),
			{ statusCode: 400 },
		);
	}

	const hasHistory = Array.isArray(backupData.marketHistory);
	const hasAccounts = Array.isArray(backupData.accounts);

	if (!hasHistory && !hasAccounts && !backupData.marketState) {
		throw Object.assign(
			new Error(
				"O arquivo de backup não contém dados reconhecíveis de histórico, contas ou estado.",
			),
			{ statusCode: 400 },
		);
	}

	const currentSnapshot = await exportBackupSnapshot(simulator.store.repository);
	const backupDir = path.join(simulator.store.dataDir, "backups");
	const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
	const safetyBackupPath = path.join(
		backupDir,
		`market-state.pre-restore-${timestamp}.json`,
	);

	await writeJson(safetyBackupPath, currentSnapshot).catch(() => {});

	const completeSnapshot = [
		"accounts",
		"assets",
		"portfolios",
		"orders",
		"trades",
		"marketHistory",
		"marketEvents",
		"marketState",
	].every((field) => Object.hasOwn(backupData, field));

	const snapshotToRestore = completeSnapshot
		? backupData
		: convertLegacyBackupToFullSnapshot(backupData);

	await simulator.store.repository.replaceFullSnapshot(snapshotToRestore);

	const reloaded = await simulator.store.load();
	simulator.initialize(reloaded);

	if (
		simulator.recoveryAdministrator &&
		![...simulator.accounts.values()].some(
			(account) => account.isSystemAdmin === true,
		)
	) {
		simulator.accounts.set(
			simulator.recoveryAdministrator.accountId,
			simulator.recoveryAdministrator,
		);

		await simulator.persist();
	}

	logger.info("backup.restored", {
		accountsCount: simulator.accounts.size,
		historyTicks: simulator.history.length,
		currentPrice: simulator.history[simulator.history.length - 1]?.price,
	});

	return {
		accountsCount: simulator.accounts.size,
		historyTicksCount: simulator.history.length,
		tradesCount: simulator.recentTrades.length,
		currentPrice: simulator.history[simulator.history.length - 1]?.price,
		safetyBackupFile: safetyBackupPath,
	};
};
