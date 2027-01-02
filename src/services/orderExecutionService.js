import { randomUUID } from "node:crypto";
import {
	MAX_ACCOUNT_HISTORY,
	MAX_ORDER_IMPACT_PERCENT,
	MAX_ORDER_NOTIONAL_USD,
	MAX_PUBLIC_TRADES,
	REFERENCE_LIQUIDITY_USD,
} from "../config/constants.js";
import { account as DomainAccount } from "../../domain/account.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";
import { order as DomainOrder } from "../../domain/order.js";
import { portifolio as DomainPortfolio } from "../../domain/portifolio.js";
import { position as DomainPosition } from "../../domain/positions.js";
import { logger } from "../utils/logger.js";
import {
	addAsset,
	addMoney,
	roundAsset,
	roundMoney,
	subtractAsset,
	subtractMoney,
} from "../utils/money.js";
import { validateAndCalculateOrder } from "./orderService.js";
import { toOrderResponse } from "./portfolioService.js";

/**
 * Executa uma ordem multi-ativo (tickers diferentes de SIM).
 */
const executeMultiAssetOrder = async (simulator, account, accountId, requestedAssetId, input) => {
	const asset = await simulator.store.repository.getAsset(requestedAssetId);
	if (!asset) {
		throw Object.assign(new Error("Ticker não encontrado."), {
			statusCode: 404,
		});
	}
	if (
		asset.operationalStatus !== "active" ||
		asset.dataSource === "external" ||
		asset.dataSource === "unavailable"
	) {
		throw Object.assign(
			new Error("Ticker indisponível para negociação."),
			{ statusCode: 409 },
		);
	}

	if (
		typeof input.clientOrderId === "string" &&
		account.history?.some(
			(trade) =>
				trade.clientOrderId === input.clientOrderId &&
				trade.assetId === requestedAssetId,
		)
	) {
		throw Object.assign(new Error("Ordem duplicada."), {
			statusCode: 409,
		});
	}

	const side = input.side;
	if (side !== "BUY" && side !== "SELL") {
		throw Object.assign(new Error("side deve ser BUY ou SELL."), {
			statusCode: 400,
		});
	}

	const currentPrice = roundMoney(asset.currentPrice);
	if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
		throw Object.assign(new Error("Preço do ticker inválido."), {
			statusCode: 409,
		});
	}

	let amount;
	let total;
	if (side === "BUY") {
		const quoteAmount = Number(input.quoteAmount ?? input.amount);
		if (!Number.isFinite(quoteAmount) || quoteAmount <= 0) {
			throw Object.assign(
				new Error("Informe amount maior que zero para compra."),
				{ statusCode: 400 },
			);
		}
		if (quoteAmount > MAX_ORDER_NOTIONAL_USD) {
			throw Object.assign(
				new Error(`O limite por ordem é US$ ${MAX_ORDER_NOTIONAL_USD}.`),
				{ statusCode: 400 },
			);
		}
		total = roundMoney(quoteAmount);
		if (total > account.balance) {
			throw Object.assign(new Error("Saldo virtual insuficiente."), {
				statusCode: 400,
			});
		}
		amount = roundAsset(total / currentPrice);
	} else {
		amount = roundAsset(Number(input.assetAmount ?? input.amount));
		if (!Number.isFinite(amount) || amount <= 0) {
			throw Object.assign(
				new Error("Informe quantidade válida maior que zero para venda."),
				{ statusCode: 400 },
			);
		}
		if (!account.positionsByAsset || !account.positionsByAsset[requestedAssetId]) {
			throw Object.assign(new Error("Saldo de ativo insuficiente."), {
				statusCode: 400,
			});
		}
		const position = account.positionsByAsset[requestedAssetId];
		if (amount > position.quantity) {
			throw Object.assign(new Error("Saldo de ativo insuficiente."), {
				statusCode: 400,
			});
		}
		total = roundMoney(amount * currentPrice);
		if (total > MAX_ORDER_NOTIONAL_USD) {
			throw Object.assign(
				new Error(`O limite por ordem é US$ ${MAX_ORDER_NOTIONAL_USD}.`),
				{ statusCode: 400 },
			);
		}
	}

	if (amount <= 0 || total <= 0) {
		throw Object.assign(
			new Error("A ordem é menor que a precisão mínima permitida."),
			{ statusCode: 400 },
		);
	}

	if (!account.positionsByAsset) account.positionsByAsset = {};
	const existing =
		account.positionsByAsset[requestedAssetId] ||
		new DomainPortfolio({
			accountId: account.accountId,
			assetId: requestedAssetId,
			quantity: 0,
			averagePrice: 0,
			positions: [],
			realizedProfit: 0,
		});

	const accountSnapshot = {
		balance: account.balance,
		positionsByAsset: {
			...account.positionsByAsset,
			[requestedAssetId]: new DomainPortfolio({
				accountId: account.accountId,
				assetId: requestedAssetId,
				quantity: existing.quantity,
				averagePrice: existing.averagePrice,
				realizedProfit: existing.realizedProfit,
				positions: existing.positions.map((position) => new DomainPosition(position)),
			}),
		},
		history: account.history,
	};
	const recentTradesSnapshot = simulator.recentTrades;
	const timestamp = new Date().toISOString();
	const orderId = randomUUID();
	let realizedProfit = 0;

	if (side === "BUY") {
		account.balance = subtractMoney(account.balance, total);
		existing.quantity = addAsset(existing.quantity, amount);
		existing.positions.push(
			new DomainPosition({
				positionId: randomUUID(),
				orderId,
				assetId: requestedAssetId,
				buyPrice: currentPrice,
				quantity: amount,
				initialQuantity: amount,
				totalCost: total,
				createdAt: timestamp,
			}),
		);
		existing.averagePrice = roundMoney(
			existing.positions.reduce((sum, position) => sum + position.totalCost, 0) /
				existing.quantity,
		);
	} else {
		account.balance = addMoney(account.balance, total);
		let remaining = amount;
		let costSold = 0;
		for (const position of existing.positions) {
			if (remaining <= 0) break;
			const sold = Math.min(position.quantity, remaining);
			costSold = addMoney(costSold, roundMoney(sold * position.buyPrice));
			position.quantity = subtractAsset(position.quantity, sold);
			position.totalCost = roundMoney(position.quantity * position.buyPrice);
			remaining = subtractAsset(remaining, sold);
		}
		existing.positions = existing.positions.filter(
			(position) => position.quantity > 0,
		);
		existing.quantity = subtractAsset(existing.quantity, amount);
		realizedProfit = roundMoney(total - costSold);
		existing.realizedProfit = roundMoney(existing.realizedProfit + realizedProfit);
		if (existing.quantity <= 0) {
			existing.quantity = 0;
			existing.averagePrice = 0;
			existing.positions = [];
		} else {
			existing.averagePrice = roundMoney(
				existing.positions.reduce((sum, position) => sum + position.totalCost, 0) /
					existing.quantity,
			);
		}
	}
	account.positionsByAsset[requestedAssetId] = existing;

	const order = new DomainOrder({
		id: orderId,
		orderId,
		assetId: requestedAssetId,
		timestamp,
		executedAt: timestamp,
		type: side,
		side,
		requestedPrice: currentPrice,
		executionPrice: currentPrice,
		price: currentPrice,
		amount,
		quantity: amount,
		total,
		commission: 0,
		status: "FILLED",
		clientOrderId:
			typeof input.clientOrderId === "string" ? input.clientOrderId : null,
		realizedProfit: side === "SELL" ? realizedProfit : 0,
		impactPercent: 0,
		accountId: account.accountId,
		username: account.username,
		createdAt: timestamp,
		updatedAt: timestamp,
	});

	account.history = [order, ...account.history].slice(0, MAX_ACCOUNT_HISTORY);
	simulator.recentTrades = [
		{
			id: orderId,
			assetId: requestedAssetId,
			side,
			price: currentPrice,
			amount,
			total,
			impactPercent: 0,
			accountId: account.accountId,
			username: account.username,
			timestamp,
		},
		...simulator.recentTrades,
	].slice(0, MAX_PUBLIC_TRADES);

	try {
		await simulator.persist();
	} catch (error) {
		if (!error.syncConflict) {
			account.balance = accountSnapshot.balance;
			account.positionsByAsset = accountSnapshot.positionsByAsset;
			account.history = accountSnapshot.history;
			simulator.recentTrades = recentTradesSnapshot;
		}
		throw error;
	}

	return {
		order: toOrderResponse(order),
		account: simulator.getAccount(accountId),
		market: simulator.getStatus(),
	};
};

/**
 * Executa uma ordem no ativo principal SIM com impacto no preço.
 */
const executeSimOrder = async (simulator, account, accountId, input) => {
	const current = simulator.history[simulator.history.length - 1];

	const { amount, total, selectedPosition } = validateAndCalculateOrder(
		account,
		input,
		current.price,
	);

	const notional = total;
	const impactPercent = Math.min(
		MAX_ORDER_IMPACT_PERCENT,
		(notional / REFERENCE_LIQUIDITY_USD) * MAX_ORDER_IMPACT_PERCENT,
	);

	const signedImpact = input.side === "BUY" ? impactPercent : -impactPercent;

	const updatedPrice = Number(
		Math.max(0.01, current.price * (1 + signedImpact / 100)).toFixed(2),
	);

	const timestamp = new Date().toISOString();

	const order = new DomainOrder({
		id: randomUUID(),
		timestamp,
		type: input.side,
		side: input.side,
		price: current.price,
		amount,
		quantity: amount,
		total,
		impactPercent: Number(signedImpact.toFixed(4)),
		accountId: account.accountId,
		username:
			typeof account.username === "string" && account.username.trim()
				? account.username
				: account.accountId,
		createdAt: timestamp,
		updatedAt: timestamp,
	});

	const accountBefore = {
		...account,
		positions: Array.isArray(account.positions)
			? account.positions.map((p) => new DomainPosition(p))
			: [],
		history: account.history,
	};
	const historyBefore = simulator.history;
	const tradesBefore = simulator.recentTrades;
	const volumesBefore = [
		simulator.totalVolume,
		simulator.buyVolume,
		simulator.sellVolume,
	];

	if (input.side === "BUY") {
		account.balance = subtractMoney(account.balance, total);
		account.assetBalance = addAsset(account.assetBalance, amount);

		const newPosition = new DomainPosition({
			positionId: randomUUID(),
			orderId: order.id,
			buyPrice: current.price,
			quantity: amount,
			initialQuantity: amount,
			totalCost: total,
			createdAt: timestamp,
		});

		if (!Array.isArray(account.positions)) {
			account.positions = [];
		}
		account.positions.push(newPosition);

		const totalCost = account.positions.reduce((sum, p) => sum + p.totalCost, 0);
		account.averagePrice =
			account.assetBalance > 0 ? roundMoney(totalCost / account.assetBalance) : 0;

		simulator.buyVolume = addMoney(simulator.buyVolume, total);
		order.positionId = newPosition.positionId;
		order.buyPrice = newPosition.buyPrice;
	} else {
		account.balance = addMoney(account.balance, total);
		simulator.sellVolume = addMoney(simulator.sellVolume, total);

		let realizedProfit = 0;
		let soldPositionId = null;
		let soldBuyPrice = null;

		if (selectedPosition) {
			soldPositionId = selectedPosition.positionId;
			soldBuyPrice = selectedPosition.buyPrice;
			const costOfSold = roundMoney(amount * selectedPosition.buyPrice);
			realizedProfit = roundMoney(total - costOfSold);

			selectedPosition.quantity = subtractAsset(selectedPosition.quantity, amount);
			selectedPosition.totalCost = roundMoney(
				selectedPosition.quantity * selectedPosition.buyPrice,
			);

			account.positions = (account.positions || []).filter((p) => p.quantity > 0);
		} else {
			let remainingToSell = amount;
			let totalCostOfSold = 0;

			if (Array.isArray(account.positions) && account.positions.length > 0) {
				for (const pos of account.positions) {
					if (remainingToSell <= 0) break;
					const sellFromPos = Math.min(pos.quantity, remainingToSell);
					totalCostOfSold = addMoney(
						totalCostOfSold,
						roundMoney(sellFromPos * pos.buyPrice),
					);
					pos.quantity = subtractAsset(pos.quantity, sellFromPos);
					pos.totalCost = roundMoney(pos.quantity * pos.buyPrice);
					remainingToSell = subtractAsset(remainingToSell, sellFromPos);
				}
				account.positions = account.positions.filter((p) => p.quantity > 0);
			} else {
				totalCostOfSold = roundMoney(
					amount * (account.averagePrice || current.price),
				);
			}

			realizedProfit = roundMoney(total - totalCostOfSold);
		}

		account.assetBalance = subtractAsset(account.assetBalance, amount);

		if (
			account.assetBalance <= 0 ||
			!Array.isArray(account.positions) ||
			account.positions.length === 0
		) {
			account.assetBalance = 0;
			account.averagePrice = 0;
			account.positions = [];
		} else {
			const totalCost = account.positions.reduce((sum, p) => sum + p.totalCost, 0);
			account.averagePrice = roundMoney(totalCost / account.assetBalance);
		}

		order.positionId = soldPositionId;
		order.buyPrice = soldBuyPrice;
		order.realizedProfit = realizedProfit;
		order.realizedProfitPercent =
			total > 0 && total - realizedProfit > 0
				? Number(((realizedProfit / (total - realizedProfit)) * 100).toFixed(2))
				: 0;
	}

	account.history = [order, ...account.history].slice(0, MAX_ACCOUNT_HISTORY);
	simulator.totalVolume = addMoney(simulator.totalVolume, total);

	simulator.history = [
		...simulator.history,
		new MarketHistory({
			assetId: current.assetId || "SIM",
			sequence: current.sequence + 1,
			price: updatedPrice,
			updatedAt: timestamp,
		}),
	].slice(-50);

	simulator.recentTrades = [
		{
			id: order.id,
			side: order.type,
			price: order.price,
			amount: order.amount,
			total: order.total,
			impactPercent: order.impactPercent,
			accountId: order.accountId,
			username: order.username,
			timestamp,
		},
		...simulator.recentTrades,
	].slice(0, MAX_PUBLIC_TRADES);

	try {
		await simulator.persist();
	} catch (error) {
		if (!error.syncConflict) {
			simulator.accounts.set(accountId, new DomainAccount(accountBefore));
			simulator.history = historyBefore;
			simulator.recentTrades = tradesBefore;
			[simulator.totalVolume, simulator.buyVolume, simulator.sellVolume] =
				volumesBefore;
		}
		throw error;
	}

	logger.info("order.executed", {
		accountId,
		orderId: order.id,
		side: input.side,
		amount,
		total,
		previousPrice: current.price,
		currentPrice: updatedPrice,
		impactPercent: Number(signedImpact.toFixed(4)),
	});

	return {
		order: toOrderResponse(order),
		account: simulator.getAccount(accountId),
		market: simulator.getStatus(),
	};
};

/**
 * Executa uma ordem de compra ou venda para o ativo SIM ou outro ticker.
 *
 * @param {object} simulator - Instância do simulador.
 * @param {string} accountId - Conta que executará a ordem.
 * @param {object} input - Parâmetros da ordem.
 * @returns {Promise<{ order: object, account: object, market: object }>}
 */
export const executeOrder = async (simulator, accountId, input) => {
	const account = simulator.accounts.get(accountId);

	if (!account) {
		throw Object.assign(new Error("Conta não encontrada."), {
			statusCode: 404,
		});
	}

	const requestedAssetId =
		typeof input.assetId === "string" && input.assetId.trim()
			? input.assetId.trim()
			: "SIM";

	if (requestedAssetId !== "SIM") {
		return executeMultiAssetOrder(
			simulator,
			account,
			accountId,
			requestedAssetId,
			input,
		);
	}

	return executeSimOrder(simulator, account, accountId, input);
};
