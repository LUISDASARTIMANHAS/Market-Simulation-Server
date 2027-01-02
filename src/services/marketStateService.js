import { account as DomainAccount } from "../../domain/account.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";
import { order as DomainOrder } from "../../domain/order.js";
import { portifolio as DomainPortfolio } from "../../domain/portifolio.js";
import { position as DomainPosition } from "../../domain/positions.js";

export const normalizeMarketHistory = (marketHistory) => {
	if (!Array.isArray(marketHistory)) {
		return null;
	}

	const validHistory = marketHistory.filter(
		(tick) =>
			Number.isInteger(tick.sequence) &&
			Number.isFinite(tick.price) &&
			tick.price > 0 &&
			typeof tick.updatedAt === "string",
	);

	return validHistory.length > 0
		? validHistory.slice(-50).map((tick) => new MarketHistory(tick))
		: null;
};

import { MAX_ACCOUNT_HISTORY } from "../config/constants.js";
import { roundMoney, roundAsset } from "../utils/money.js";

export const normalizeMarketAccounts = (savedAccounts) => {
	if (!Array.isArray(savedAccounts)) {
		return null;
	}

	return new Map(
		savedAccounts
			.filter(
				(account) =>
					typeof account.accountId === "string" &&
					typeof account.keyHash === "string" &&
					/^[a-f0-9]{64}$/.test(account.keyHash) &&
					Number.isFinite(account.balance) &&
					account.balance >= 0 &&
					Number.isFinite(account.assetBalance) &&
					account.assetBalance >= 0,
			)
			.map((account) => {
				const username =
					typeof account.username === "string" && account.username.trim()
						? account.username.trim()
						: account.accountId;

				let positions = Array.isArray(account.positions)
					? account.positions
							.filter(
								(p) =>
									p &&
									typeof p.positionId === "string" &&
									Number.isFinite(p.quantity) &&
									p.quantity > 0,
							)
							.map((p) => new DomainPosition({
								positionId: p.positionId,
								orderId: p.orderId || p.positionId,
								buyPrice: roundMoney(Number.isFinite(p.buyPrice) ? p.buyPrice : 0),
								quantity: roundAsset(p.quantity),
								initialQuantity: roundAsset(
									Number.isFinite(p.initialQuantity) ? p.initialQuantity : p.quantity,
								),
								totalCost: roundMoney(
									Number.isFinite(p.totalCost) ? p.totalCost : p.quantity * p.buyPrice,
								),
								createdAt: p.createdAt || account.createdAt || new Date().toISOString(),
							}))
					: [];

				const positionsByAsset =
					account.positionsByAsset && typeof account.positionsByAsset === "object"
						? Object.fromEntries(
							Object.entries(account.positionsByAsset)
								.filter(([assetId, position]) =>
									typeof assetId === "string"
									&& position
									&& typeof position === "object"
									&& Number.isFinite(position.quantity)
									&& position.quantity >= 0,
								)
								.map(([assetId, position]) => [
									assetId,
									new DomainPortfolio({
										accountId: account.accountId,
										assetId,
										quantity: roundAsset(position.quantity),
										averagePrice: roundMoney(position.averagePrice || 0),
										realizedProfit: roundMoney(position.realizedProfit || 0),
										positions: Array.isArray(position.positions)
											? position.positions.map((lot) => new DomainPosition(lot))
											: [],
									}),
								]),
						)
						: {};
				const watchedAssetIds = Array.isArray(account.watchedAssetIds)
					? account.watchedAssetIds.filter((assetId) => typeof assetId === "string")
					: ["SIM"];
				const favoriteAssetIds = Array.isArray(account.favoriteAssetIds)
					? account.favoriteAssetIds.filter((assetId) => typeof assetId === "string")
					: ["SIM"];

				// Se houver saldo de ativos sem posições individualizadas registradas, cria um lote inicial
				if (positions.length === 0 && account.assetBalance > 0) {
					positions.push(new DomainPosition({
						positionId: `pos-${account.accountId}-init`,
						orderId: `init-${account.accountId}`,
						buyPrice: roundMoney(Number.isFinite(account.averagePrice) && account.averagePrice > 0 ? account.averagePrice : 100),
						quantity: roundAsset(account.assetBalance),
						initialQuantity: roundAsset(account.assetBalance),
						totalCost: roundMoney(
							account.assetBalance *
								(Number.isFinite(account.averagePrice) && account.averagePrice > 0 ? account.averagePrice : 100),
						),
						createdAt: account.updatedAt || account.createdAt || new Date().toISOString(),
					}));
				}

				return [
					account.accountId,
					new DomainAccount({
						...account,
						username,
						averagePrice: Number.isFinite(account.averagePrice)
							? account.averagePrice
							: 0,
						positions,
						positionsByAsset,
						watchedAssetIds,
						favoriteAssetIds,
						history: Array.isArray(account.history)
							? account.history
									.slice(0, MAX_ACCOUNT_HISTORY)
									.map((item) => new DomainOrder(item))
							: [],
					}),
				];
			}),
	);
};
