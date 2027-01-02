import { fileURLToPath } from "node:url";
import { fopen } from "npm-package-nodejs-utils-lda";
import {
	MARKET_EVENT_MAX_INTERVAL_MS,
	MARKET_EVENT_MIN_INTERVAL_MS,
	MARKET_MEAN_REVERSION_RATE,
	MARKET_REFERENCE_PRICE,
} from "../config/constants.js";
import { event as MarketEvent } from "../../domain/marketEvent.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";

const MARKET_EVENTS_FILE = fileURLToPath(
	new URL("../config/market-events.json", import.meta.url),
);

/**
 * Carrega e valida o catálogo de eventos simulados do mercado.
 *
 * @param {string} [eventsFile=MARKET_EVENTS_FILE]
 * @returns {Array<object>}
 */
export const loadMarketEventsCatalog = (eventsFile = MARKET_EVENTS_FILE) => {
	const events = fopen(eventsFile);

	if (
		!Array.isArray(events) ||
		events.length === 0 ||
		events.some(
			(event) =>
				typeof event.category !== "string" ||
				typeof event.title !== "string" ||
				typeof event.description !== "string" ||
				!Number.isFinite(event.minImpact) ||
				!Number.isFinite(event.maxImpact) ||
				event.minImpact >= event.maxImpact,
		)
	) {
		throw new Error(`Catálogo de eventos inválido: ${eventsFile}`);
	}

	return events;
};

export const MARKET_EVENTS = loadMarketEventsCatalog();

/**
 * Gera um número aleatório dentro do intervalo informado.
 */
const randomBetween = (minimum, maximum) =>
	minimum + Math.random() * (maximum - minimum);

/**
 * Calcula o horário do próximo evento de mercado.
 */
export const scheduleNextMarketEvent = () => {
	const delay = randomBetween(
		MARKET_EVENT_MIN_INTERVAL_MS,
		MARKET_EVENT_MAX_INTERVAL_MS,
	);

	return new Date(Date.now() + delay).toISOString();
};

/**
 * Seleciona um evento e calcula o próximo preço do ativo.
 */
export const calculateMarketEvent = (previous, events = MARKET_EVENTS) => {
	const template = events[Math.floor(Math.random() * events.length)];

	const meanReversionPercent =
		Math.log(MARKET_REFERENCE_PRICE / previous.price) *
		MARKET_MEAN_REVERSION_RATE *
		100;
	const changePercent =
		randomBetween(template.minImpact, template.maxImpact) +
		meanReversionPercent;

	const actualImpactPercent = (Math.exp(changePercent / 100) - 1) * 100;

	const price = Number(
		Math.max(0.01, previous.price * Math.exp(changePercent / 100)).toFixed(2),
	);

	const occurredAt = new Date().toISOString();

	return {
		tick: new MarketHistory({
			assetId: previous.assetId || "SIM",
			sequence: previous.sequence + 1,
			price,
			updatedAt: occurredAt,
		}),
		event: new MarketEvent({
			assetId: previous.assetId || "SIM",
			category: template.category,
			title: template.title,
			description: template.description,
			impactPercent: Number(actualImpactPercent.toFixed(4)),
			occurredAt,
		}),
	};
};
