import { addMoney, roundAsset, roundMoney } from "../utils/money.js";

const ORDER_RESPONSE_FIELDS = [
	"id",
	"orderId",
	"assetId",
	"timestamp",
	"executedAt",
	"type",
	"side",
	"requestedPrice",
	"executionPrice",
	"price",
	"amount",
	"quantity",
	"total",
	"commission",
	"status",
	"clientOrderId",
	"realizedProfit",
	"impactPercent",
	"accountId",
	"username",
	"positionId",
	"buyPrice",
	"realizedProfitPercent",
];

/**
 * Converte um registro de ordem interno para o formato público da API.
 *
 * @param {object} order - Registro de ordem.
 * @returns {object}
 */
export const toOrderResponse = (order) =>
	Object.fromEntries(
		ORDER_RESPONSE_FIELDS.flatMap((field) => {
			const value = order[field];
			if (value === undefined || (["orderId", "assetId"].includes(field) && !value)) {
				return [];
			}
			if (field === "quantity" && !order.executedAt) return [];
			if (field === "status" && !order.executedAt) return [];
			return [[field, value]];
		}),
	);

/**
 * Retorna os dados públicos de uma conta, incluindo saldo, posições,
 * valorização dos ativos e resultados financeiros.
 *
 * @param {object | undefined} account - Conta em memória.
 * @param {number} currentPrice - Cotação mais recente do ativo SIM.
 * @param {{ positionsLimit?: number, positionsOffset?: number, assetId?: string | null }} [options]
 * @returns {object | null}
 */
export const buildPublicAccountView = (
	account,
	currentPrice,
	{ positionsLimit = Infinity, positionsOffset = 0, assetId = null } = {},
) => {
	if (!account) return null;

	const offset =
		Number.isSafeInteger(positionsOffset) && positionsOffset > 0
			? positionsOffset
			: 0;
	const limit =
		Number.isSafeInteger(positionsLimit) && positionsLimit >= 0
			? positionsLimit
			: Infinity;
	const assetFilter = typeof assetId === "string" && assetId ? assetId : null;

	const assetPositionGroups = Object.entries(account.positionsByAsset || {}).filter(
		([positionAssetId]) => !assetFilter || positionAssetId === assetFilter,
	);
	const totalPositionCount =
		(!assetFilter || assetFilter === "SIM" ? (account.positions || []).length : 0) +
		assetPositionGroups.reduce(
			(total, [, position]) => total + (position.positions || []).length,
			0,
		);

	let positionCursor = 0;
	const selectPositionPage = (items) => {
		const start = Math.max(0, offset - positionCursor);
		const end = Math.min(items.length, offset + limit - positionCursor);
		positionCursor += items.length;
		return end > start ? items.slice(start, end) : [];
	};

	const accountPositions =
		!assetFilter || assetFilter === "SIM"
			? selectPositionPage(account.positions || [])
			: [];
	const positionsByAsset = {};

	for (const [positionAssetId, position] of assetPositionGroups) {
		positionsByAsset[positionAssetId] = {
			quantity: position.quantity,
			averagePrice: position.averagePrice,
			realizedProfit: position.realizedProfit || 0,
			positions: selectPositionPage(position.positions || []).map((lot) => {
				const value = roundMoney(
					lot.quantity * (positionAssetId === "SIM" ? currentPrice : lot.buyPrice),
				);
				const cost = roundMoney(lot.quantity * lot.buyPrice);

				return {
					...lot,
					currentValue: value,
					profit: roundMoney(value - cost),
					status: value > cost ? "PROFIT" : value < cost ? "LOSS" : "EVEN",
				};
			}),
		};
	}

	const positions = accountPositions.map((pos) => {
		const currentValue = roundMoney(pos.quantity * currentPrice);
		const totalCost = roundMoney(pos.quantity * pos.buyPrice);
		const profit = roundMoney(currentValue - totalCost);
		const profitPercent =
			totalCost > 0
				? Number((((currentValue - totalCost) / totalCost) * 100).toFixed(2))
				: 0;

		return {
			positionId: pos.positionId,
			orderId: pos.orderId,
			buyPrice: pos.buyPrice,
			quantity: pos.quantity,
			initialQuantity: pos.initialQuantity,
			totalCost,
			currentValue,
			profit,
			profitPercent,
			status: profit > 0 ? "PROFIT" : profit < 0 ? "LOSS" : "EVEN",
			createdAt: pos.createdAt,
		};
	});

	return {
		accountId: account.accountId,
		username:
			typeof account.username === "string" && account.username.trim()
				? account.username
				: account.accountId,
		isAdmin: account.isAdmin === true,
		balance: account.balance,
		assetBalance: account.assetBalance,
		averagePrice: account.averagePrice || 0,
		currentPrice,
		estimatedSaleValue: roundMoney(account.assetBalance * currentPrice),
		watchedAssetIds: Array.isArray(account.watchedAssetIds)
			? [...new Set(account.watchedAssetIds)]
			: ["SIM"],
		favoriteAssetIds: Array.isArray(account.favoriteAssetIds)
			? [...new Set(account.favoriteAssetIds)]
			: ["SIM"],
		positions,
		positionsByAsset,
		positionsPagination: {
			offset,
			limit: Number.isFinite(limit) ? limit : totalPositionCount,
			total: totalPositionCount,
			hasMore: offset + limit < totalPositionCount,
			assetId: assetFilter,
		},
	};
};

const normalizeAssetIds = (value) => {
	if (!Array.isArray(value)) return null;
	const ids = value
		.filter((assetId) => typeof assetId === "string")
		.map((assetId) => assetId.trim())
		.filter(Boolean);
	return [...new Set(ids)].slice(0, 50);
};

/**
 * Atualiza listas de tickers monitorados e favoritos da conta.
 *
 * @param {object} account - Conta em memória.
 * @param {object} repository - Repositório para validar existência dos tickers.
 * @param {{ watchedAssetIds?: string[], favoriteAssetIds?: string[] }} input
 */
export const updateAccountWatchlist = async (account, repository, input = {}) => {
	if (!account) {
		throw Object.assign(new Error("Conta não encontrada."), {
			statusCode: 404,
		});
	}

	const watched = normalizeAssetIds(input.watchedAssetIds);
	const favorites = normalizeAssetIds(input.favoriteAssetIds);
	if (!watched && !favorites) {
		throw Object.assign(
			new Error("Informe watchedAssetIds ou favoriteAssetIds."),
			{ statusCode: 400 },
		);
	}

	if (watched) {
		for (const assetId of watched) {
			if (!(await repository.getAsset(assetId))) {
				throw Object.assign(new Error(`Ticker não encontrado: ${assetId}.`), {
					statusCode: 404,
				});
			}
		}
		account.watchedAssetIds = watched;
	}

	if (favorites) {
		for (const assetId of favorites) {
			if (!(await repository.getAsset(assetId))) {
				throw Object.assign(new Error(`Ticker não encontrado: ${assetId}.`), {
					statusCode: 404,
				});
			}
		}
		account.favoriteAssetIds = favorites;
	}
};

/**
 * Calcula o resumo consolidado da carteira multi-ativo de uma conta.
 *
 * @param {object} account - Conta em memória.
 * @param {object} repository - Repositório para leitura dos ativos.
 * @returns {Promise<object>}
 */
export const buildPortfolioSummary = async (account, repository) => {
	if (!account) {
		throw Object.assign(new Error("Conta não encontrada."), {
			statusCode: 404,
		});
	}

	const assets = await repository.getAssets();
	const assetById = new Map(assets.map((asset) => [asset.assetId, asset]));
	let allocatedCapital = 0;
	let unrealizedProfit = 0;
	let realizedProfit = 0;
	const byTicker = [];
	const categoryTotals = new Map();

	for (const [assetId, position] of Object.entries(
		account.positionsByAsset || {},
	)) {
		const asset = assetById.get(assetId);
		if (position.realizedProfit) {
			realizedProfit = addMoney(realizedProfit, position.realizedProfit);
		}
		if (!asset || position.quantity <= 0) continue;

		const quoteAvailable =
			asset.operationalStatus === "active" && asset.dataSource === "simulated";
		const currentPrice = quoteAvailable ? roundMoney(asset.currentPrice) : null;
		const costBasis = (position.positions || []).reduce(
			(sum, lot) => addMoney(sum, lot.totalCost),
			0,
		);
		const marketValue =
			currentPrice === null ? 0 : roundMoney(position.quantity * currentPrice);
		const unrealized =
			currentPrice === null ? 0 : roundMoney(marketValue - costBasis);

		unrealizedProfit = addMoney(unrealizedProfit, unrealized);
		allocatedCapital = addMoney(allocatedCapital, marketValue);

		const category = asset.categorySlug || "sem-categoria";
		const categoryValue = categoryTotals.get(category) || 0;
		categoryTotals.set(category, addMoney(categoryValue, marketValue));

		byTicker.push({
			assetId,
			symbol: asset.symbol,
			name: asset.name,
			category,
			quantity: roundAsset(position.quantity),
			averagePrice: roundMoney(position.averagePrice || 0),
			costBasis: roundMoney(costBasis),
			currentPrice,
			marketValue,
			unrealizedProfit: unrealized,
			realizedProfit: roundMoney(position.realizedProfit || 0),
			quoteAvailable,
		});
	}

	const balance = roundMoney(account.balance);
	const totalEquity = roundMoney(balance + allocatedCapital);
	const distributionBase = allocatedCapital;
	const distributionByTicker = byTicker.map((ticker) => ({
		...ticker,
		allocationPercent:
			distributionBase > 0
				? Number(((ticker.marketValue / distributionBase) * 100).toFixed(2))
				: 0,
	}));
	const distributionByCategory = [...categoryTotals.entries()].map(
		([category, value]) => ({
			category,
			marketValue: roundMoney(value),
			allocationPercent:
				distributionBase > 0
					? Number(((value / distributionBase) * 100).toFixed(2))
					: 0,
		}),
	);

	return {
		accountId: account.accountId,
		balance,
		allocatedCapital,
		totalEquity,
		realizedProfit: roundMoney(realizedProfit),
		unrealizedProfit: roundMoney(unrealizedProfit),
		openPositionCount: byTicker.filter((ticker) => ticker.quantity > 0).length,
		selectedAssetCount: Array.isArray(account.watchedAssetIds)
			? account.watchedAssetIds.length
			: 0,
		activeAssetCount: assets.filter(
			(asset) =>
				asset.operationalStatus === "active" &&
				asset.dataSource === "simulated",
		).length,
		distributionBase,
		distributionByTicker,
		distributionByCategory,
	};
};

/**
 * Retorna o histórico de ordens de uma conta formatado para resposta pública.
 *
 * @param {object | undefined} account
 * @returns {object[] | null}
 */
export const getAccountTradeHistory = (account) => {
	if (!account) return null;
	return account.history.map(toOrderResponse);
};
