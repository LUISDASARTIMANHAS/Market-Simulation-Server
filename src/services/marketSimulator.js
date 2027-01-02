import { randomUUID } from "node:crypto";
import {
	MAX_PUBLIC_TRADES,
	TICKER_INTERVAL_SECONDS,
} from "../config/constants.js";
import { marketStateStore } from "./stateStore.js";
import { logger } from "../utils/logger.js";
import {
	authenticateApiKey as authenticateApiKeyService,
	isAdministrator as isAdministratorService,
} from "./authenticationService.js";
import {
	listAccountsForAdministration as listAccountsForAdministrationService,
	validateAccountAdministrationUpdate,
	validateAccountAdministrationDeletion,
} from "./administrationService.js";
import {
	MARKET_EVENTS,
	scheduleNextMarketEvent,
	calculateMarketEvent,
} from "./marketEventService.js";
import {
	rotateAccountApiKey,
	restoreAccountApiKey,
	unregisterAccountApiKey,
} from "./apiKeyService.js";
import { createAccountRecord } from "./accountCreationService.js";
import { computeMarketIndicators } from "../utils/marketIndicators.js";
import {
	normalizeMarketHistory,
	normalizeMarketAccounts,
} from "./marketStateService.js";
import { ensureSystemAdministrator } from "./systemAdminService.js";
import {
	buildPublicAccountView,
	updateAccountWatchlist,
	buildPortfolioSummary,
	getAccountTradeHistory,
} from "./portfolioService.js";
import { executeOrder } from "./orderExecutionService.js";
import {
	exportBackupSnapshot,
	restoreMarketBackup,
} from "./backupService.js";
import { account as DomainAccount } from "../../domain/account.js";
import { event as MarketEvent } from "../../domain/marketEvent.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";

/**
 * Simulador de mercado com carteiras virtuais e ordens de compra e venda.
 *
 * Atua como autoridade central em memória, mantendo a fila de execução
 * serializada e delegando regras específicas para serviços especializados.
 */
class MarketSimulator {
	/**
	 * Inicializa as estruturas de dados do simulador.
	 *
	 * @param {object} store - Repositório utilizado para persistência.
	 */
	constructor(store = marketStateStore) {
		this.store = store;

		this.history = [
			new MarketHistory({
				assetId: "SIM",
				sequence: 0,
				price: 100,
				updatedAt: new Date().toISOString(),
			}),
		];

		this.interval = null;
		this.accounts = new Map();
		this.recentTrades = [];

		this.totalVolume = 0;
		this.buyVolume = 0;
		this.sellVolume = 0;

		this.operationQueue = Promise.resolve();
		this.synchronizationHandler = null;

		this.latestEvent = null;
		this.events = [];
		this.nextEventAt = null;
		this.recoveryAdministrator = null;
	}

	/**
	 * Restaura os dados do mercado a partir do estado carregado do repositório.
	 *
	 * @param {Record<string, unknown>} state - Estado recuperado do armazenamento.
	 * @returns {void}
	 */
	initialize(state) {
		const savedHistory = normalizeMarketHistory(state.marketHistory);
		if (savedHistory) {
			this.history = savedHistory;
		}

		const savedAccounts = normalizeMarketAccounts(state.accounts);
		if (savedAccounts) {
			this.accounts = savedAccounts;
		}

		this.recentTrades = Array.isArray(state.recentTrades)
			? state.recentTrades.slice(0, MAX_PUBLIC_TRADES)
			: [];

		this.totalVolume = Number.isFinite(state.totalVolume)
			? state.totalVolume
			: 0;
		this.buyVolume = Number.isFinite(state.buyVolume) ? state.buyVolume : 0;
		this.sellVolume = Number.isFinite(state.sellVolume) ? state.sellVolume : 0;

		this.events = Array.isArray(state.marketEvents)
			? state.marketEvents.map((event) => new MarketEvent(event))
			: Array.isArray(state.events)
				? state.events.map((event) => new MarketEvent(event))
				: [];

		this.latestEvent =
			state.latestMarketEvent &&
			typeof state.latestMarketEvent.title === "string"
				? new MarketEvent(state.latestMarketEvent)
				: this.events[0] || null;

		if (this.latestEvent && this.events.length === 0) {
			this.events.push(
				new MarketEvent({
					...this.latestEvent,
					eventId: this.latestEvent.eventId || `ev-${Date.now()}`,
					assetId: "SIM",
				}),
			);
		}

		this.nextEventAt =
			typeof state.nextMarketEventAt === "string" &&
			Number.isFinite(Date.parse(state.nextMarketEventAt))
				? state.nextMarketEventAt
				: null;
	}

	/**
	 * Processa um possível evento de mercado e salva as alterações.
	 *
	 * @returns {Promise<void>}
	 */
	tick() {
		return this.enqueue(async () => {
			if (!this.nextEventAt) this.scheduleNextEvent();
			if (Date.now() < Date.parse(this.nextEventAt)) return;

			const previous = this.history[this.history.length - 1];
			const historyBefore = [...this.history];
			const eventsBefore = [...this.events];
			const latestEventBefore = this.latestEvent;
			const nextEventAtBefore = this.nextEventAt;

			const { tick, event } = calculateMarketEvent(previous, MARKET_EVENTS);

			this.history.push(tick);
			if (this.history.length > 50) this.history.shift();

			const eventRecord = new MarketEvent({
				...event,
				eventId: randomUUID(),
				assetId: "SIM",
			});

			this.events.unshift(eventRecord);
			this.latestEvent = eventRecord;
			this.scheduleNextEvent();

			logger.info("market.event_applied", {
				category: event.category,
				title: event.title,
				previousPrice: previous.price,
				currentPrice: tick.price,
				impactPercent: event.impactPercent,
				sequence: tick.sequence,
				nextEventAt: this.nextEventAt,
			});

			try {
				await this.persist();
			} catch (error) {
				if (!error.syncConflict) {
					this.history = historyBefore;
					this.events = eventsBefore;
					this.latestEvent = latestEventBefore;
					this.nextEventAt = nextEventAtBefore;
				}
				throw error;
			}
		});
	}

	/**
	 * Agenda o próximo evento de mercado dentro da janela configurada.
	 *
	 * @returns {void}
	 */
	scheduleNextEvent() {
		this.nextEventAt = scheduleNextMarketEvent();
	}

	/**
	 * Inicia o temporizador que verifica periodicamente a ocorrência de eventos.
	 *
	 * @returns {boolean} true se iniciou; false se já estava em execução.
	 */
	start() {
		if (this.interval) return false;
		if (!this.nextEventAt) this.scheduleNextEvent();

		this.interval = setInterval(() => {
			this.tick().catch((error) =>
				logger.error("market.tick_failed", { message: error.message }),
			);
		}, TICKER_INTERVAL_SECONDS * 1000);

		logger.info("market.ticker_started", {
			tickIntervalSeconds: TICKER_INTERVAL_SECONDS,
			nextEventAt: this.nextEventAt,
		});

		return true;
	}

	/**
	 * Para o temporizador do ativo SIM sem destruir contas ou histórico.
	 *
	 * @returns {boolean} true se o ticker estava ativo e foi pausado.
	 */
	stop() {
		if (!this.interval) return false;
		clearInterval(this.interval);
		this.interval = null;
		logger.info("market.ticker_stopped", { assetId: "SIM" });
		return true;
	}

	/**
	 * Coloca uma operação na fila de execução sequencial.
	 *
	 * @param {() => Promise<unknown>} operation - Operação assíncrona.
	 * @returns {Promise<unknown>} Resultado da operação.
	 */
	enqueue(operation) {
		const result = this.operationQueue.then(operation);
		this.operationQueue = result.catch(() => {});
		return result;
	}

	/**
	 * Salva o estado atual do simulador.
	 *
	 * @returns {Promise<unknown>} Resultado da persistência.
	 */
	persist() {
		return this.store
			.save({
				marketHistory: this.history,
				accounts: [...this.accounts.values()],
				recentTrades: this.recentTrades,
				totalVolume: this.totalVolume,
				buyVolume: this.buyVolume,
				sellVolume: this.sellVolume,
				latestMarketEvent: this.latestEvent,
				marketEvents: this.events,
				nextMarketEventAt: this.nextEventAt,
			})
			.then(async () => {
				if (this.synchronizationHandler) await this.synchronizationHandler();
			});
	}

	setSynchronizationHandler(handler) {
		this.synchronizationHandler =
			typeof handler === "function" ? handler : null;
	}

	/**
	 * Cria uma carteira virtual para um usuário comum.
	 *
	 * @param {{ username?: string, accountName?: string } | undefined} input
	 * @returns {Promise<{ account: object, apiKey: string }>}
	 */
	createAccount(input = {}) {
		return this.createAccountWithRole(input, false);
	}

	/**
	 * Cria uma conta com o papel definido pelo sistema chamador.
	 *
	 * @param {{ username?: string, accountName?: string } | undefined} input
	 * @param {boolean} isAdmin - Define se a conta será administradora.
	 * @returns {Promise<{ account: object, apiKey: string }>}
	 */
	createAccountWithRole(input = {}, isAdmin = false) {
		return this.enqueue(async () => {
			const { account, apiKey } = createAccountRecord(
				this.accounts,
				input,
				isAdmin,
			);

			this.accounts.set(account.accountId, account);

			try {
				await this.persist();
			} catch (error) {
				this.accounts.delete(account.accountId);
				unregisterAccountApiKey(apiKey);
				throw error;
			}

			logger.info("account.created", {
				accountId: account.accountId,
				username: account.username,
			});

			return { account: this.getAccount(account.accountId), apiKey };
		});
	}

	/**
	 * Substitui a chave de API de uma conta.
	 *
	 * @param {string} accountId - Identificador da conta.
	 * @returns {Promise<{ account: object, apiKey: string }>}
	 */
	rotateApiKey(accountId) {
		return this.enqueue(async () => {
			const account = this.accounts.get(accountId);

			if (!account) {
				throw Object.assign(new Error("Conta não encontrada."), {
					statusCode: 404,
				});
			}

			const { apiKey, previousHash, previousActiveKeyIds } =
				rotateAccountApiKey(account);

			try {
				await this.persist();
			} catch (error) {
				restoreAccountApiKey(account, previousHash, {
					newApiKey: apiKey,
					previousActiveKeyIds,
				});
				throw error;
			}

			logger.info("account.api_key_rotated", { accountId });

			return { account: this.getAccount(accountId), apiKey };
		});
	}

	/**
	 * Autentica uma chave de API e identifica a conta correspondente.
	 *
	 * @param {string} apiKey - Chave apresentada na requisição.
	 * @returns {string | null} ID da conta autenticada ou null.
	 */
	authenticateApiKey(apiKey) {
		return authenticateApiKeyService(this.accounts, apiKey);
	}

	/**
	 * Verifica se uma conta possui privilégios administrativos.
	 *
	 * @param {string} accountId - ID da conta.
	 * @returns {boolean} Indica se a conta é administradora.
	 */
	isAdministrator(accountId) {
		return isAdministratorService(this.accounts, accountId);
	}

	/**
	 * Garante a existência de uma conta administrativa do sistema.
	 *
	 * @param {string | undefined} apiKey - Chave opcional fornecida pelo ambiente.
	 * @returns {Promise<{ accountId: string, created: boolean, apiKey: string | null }>}
	 */
	ensureAdministrator(apiKey) {
		return this.enqueue(() => this.ensureAdministratorNow(apiKey));
	}

	/**
	 * Cria ou recupera a conta administrativa do sistema sem enfileiramento.
	 *
	 * @param {string | undefined} apiKey - Credencial opcional de implantação.
	 * @returns {Promise<{ accountId: string, created: boolean, apiKey: string | null }>}
	 */
	async ensureAdministratorNow(apiKey) {
		const result = await ensureSystemAdministrator(
			this.accounts,
			() => this.persist(),
			apiKey,
		);
		this.recoveryAdministrator = result.recoveryAdministrator;
		return {
			accountId: result.accountId,
			created: result.created,
			apiKey: result.apiKey,
		};
	}

	/**
	 * Retorna os dados públicos de uma conta, incluindo saldo, posições,
	 * valorização dos ativos e resultados financeiros.
	 *
	 * @param {string} accountId - ID único da conta.
	 * @param {object} [options] - Opções de paginação e filtro de posições.
	 * @returns {object | null}
	 */
	getAccount(accountId, options = {}) {
		const account = this.accounts.get(accountId);
		const currentPrice = this.history[this.history.length - 1].price;
		return buildPublicAccountView(account, currentPrice, options);
	}

	/**
	 * Retorna os lotes e posições individuais de ativos mantidos por uma conta.
	 *
	 * @param {string} accountId - ID da conta.
	 * @returns {object[]}
	 */
	getPositions(accountId) {
		const account = this.getAccount(accountId);
		return account ? account.positions : [];
	}

	/**
	 * Atualiza listas de tickers monitorados e favoritos da conta.
	 *
	 * @param {string} accountId - ID da conta.
	 * @param {object} [input] - Listas watchedAssetIds e/ou favoriteAssetIds.
	 * @returns {Promise<object>}
	 */
	updateWatchlist(accountId, input = {}) {
		return this.enqueue(async () => {
			const account = this.accounts.get(accountId);
			await updateAccountWatchlist(account, this.store.repository, input);
			await this.persist();
			return this.getAccount(accountId);
		});
	}

	/**
	 * Retorna o resumo consolidado da carteira multi-ativo de uma conta.
	 *
	 * @param {string} accountId - ID da conta.
	 * @returns {Promise<object>}
	 */
	getPortfolioSummary(accountId) {
		return this.enqueue(() =>
			buildPortfolioSummary(
				this.accounts.get(accountId),
				this.store.repository,
			),
		);
	}

	/**
	 * Retorna o histórico de negociações de uma conta.
	 *
	 * @param {string} accountId - ID da conta.
	 * @returns {object[] | null}
	 */
	getAccountHistory(accountId) {
		return getAccountTradeHistory(this.accounts.get(accountId));
	}

	/**
	 * Lista as contas disponíveis na interface administrativa.
	 *
	 * @returns {Array<object>} Contas sem hashes de autenticação.
	 */
	listAccountsForAdministration() {
		return listAccountsForAdministrationService(this.accounts);
	}

	/**
	 * Atualiza o nome e/ou as permissões de uma conta pela administração.
	 *
	 * @param {string} accountId - Conta que será modificada.
	 * @param {{ username?: string, isAdmin?: boolean }} input - Alterações.
	 * @param {string} administratorId - Administrador solicitante.
	 * @returns {Promise<object>} Dados públicos atualizados.
	 */
	updateAccountAsAdministrator(accountId, input = {}, administratorId) {
		return this.enqueue(async () => {
			const account = this.accounts.get(accountId);

			const { username, isAdmin } = validateAccountAdministrationUpdate(
				this.accounts,
				accountId,
				input,
				administratorId,
			);

			const previous = new DomainAccount(account);

			account.username = username;
			account.isAdmin = isAdmin;
			account.updatedAt = new Date().toISOString();

			try {
				await this.persist();
			} catch (error) {
				this.accounts.set(accountId, previous);
				throw error;
			}

			logger.info("admin.account_updated", {
				administratorId,
				accountId,
				isAdmin: account.isAdmin,
			});

			return this.getAccount(accountId);
		});
	}

	/**
	 * Exclui uma conta e suas negociações públicas associadas.
	 *
	 * @param {string} accountId - Conta a excluir.
	 * @param {string} administratorId - Administrador solicitante.
	 * @returns {Promise<void>}
	 */
	deleteAccountAsAdministrator(accountId, administratorId) {
		return this.enqueue(async () => {
			const account = validateAccountAdministrationDeletion(
				this.accounts,
				accountId,
				administratorId,
			);

			const previousTrades = this.recentTrades;

			this.accounts.delete(accountId);
			this.recentTrades = this.recentTrades.filter(
				(trade) => trade.accountId !== accountId,
			);

			try {
				await this.persist();
			} catch (error) {
				this.accounts.set(accountId, account);
				this.recentTrades = previousTrades;
				throw error;
			}

			logger.info("admin.account_deleted", {
				administratorId,
				accountId,
			});
		});
	}

	/**
	 * Executa uma ordem simulada de compra ou venda.
	 *
	 * @param {string} accountId - Conta que executará a ordem.
	 * @param {object} input - Dados da ordem.
	 * @returns {Promise<{ order: object, account: object, market: object }>}
	 */
	placeOrder(accountId, input) {
		return this.enqueue(() => executeOrder(this, accountId, input));
	}

	/**
	 * Exporta uma cópia do estado completo do mercado para backup ou auditoria.
	 *
	 * @returns {Promise<object>} Snapshot exportável do mercado.
	 */
	getBackupSnapshot() {
		return exportBackupSnapshot(this.store.repository);
	}

	/**
	 * Restaura o estado do mercado a partir de um objeto de backup.
	 *
	 * @param {Record<string, any>} backupData - Conteúdo JSON do backup.
	 * @returns {Promise<{ accountsCount: number, historyTicksCount: number, tradesCount: number, currentPrice: number, safetyBackupFile: string }>}
	 */
	restoreFromBackup(backupData) {
		return this.enqueue(() => restoreMarketBackup(this, backupData));
	}

	/**
	 * Retorna os indicadores e métricas técnicas pré-processadas do mercado.
	 *
	 * @param {number} [windowTicks=30]
	 * @returns {object}
	 */
	getIndicators(windowTicks = 30) {
		return computeMarketIndicators(
			this.history,
			{
				total: this.totalVolume,
				buys: this.buyVolume,
				sells: this.sellVolume,
			},
			windowTicks,
		);
	}

	/**
	 * Retorna o estado público atual do mercado.
	 *
	 * @returns {object}
	 */
	getStatus() {
		const current = this.history[this.history.length - 1];

		const volume = {
			total: this.totalVolume,
			buys: this.buyVolume,
			sells: this.sellVolume,
		};

		return {
			currentPrice: current.price,
			sequence: current.sequence,
			updatedAt: current.updatedAt,
			history: this.history.map(({ sequence, price, updatedAt }) => ({
				sequence,
				price,
				updatedAt,
			})),
			recentTrades: this.recentTrades.map((trade) => ({ ...trade })),
			volume,
			indicators: this.getIndicators(30),
			latestEvent: this.latestEvent ? { ...this.latestEvent } : null,
			events: this.events.map((event) => ({ ...event })),
			nextEventAt: this.nextEventAt,
		};
	}

	/**
	 * Retorna a lista de todos os eventos decorridos no mercado.
	 *
	 * @param {number} [limit=Infinity]
	 * @returns {Array<object>}
	 */
	getEvents(limit = Infinity) {
		const list = this.events.map((event) => ({ ...event }));
		return Number.isFinite(limit) ? list.slice(0, limit) : list;
	}
}

export const marketSimulator = new MarketSimulator();
export { MarketSimulator };
