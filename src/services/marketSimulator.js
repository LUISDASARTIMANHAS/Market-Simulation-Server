// Importa funções criptográficas nativas do Node.js para geração de identificadores,
// criação de chaves de API, cálculo de hashes e comparação segura de credenciais.
import { randomBytes, randomUUID } from "node:crypto";

// Importa as constantes que definem os limites financeiros, os intervalos
// de eventos do mercado e a quantidade máxima de registros mantidos em memória.
import {
  INITIAL_VIRTUAL_BALANCE,
  MAX_ACCOUNT_HISTORY,
  MAX_ORDER_IMPACT_PERCENT,
  MAX_ORDER_NOTIONAL_USD,
  MAX_PUBLIC_TRADES,
  REFERENCE_LIQUIDITY_USD,
  TICKER_INTERVAL_SECONDS,
} from "../config/constants.js";

// Utilitários para manipulação de caminhos e resolução de URLs de módulos.
import path from "node:path";
import { fileURLToPath } from "node:url";

// Utilitário externo responsável pela leitura do catálogo de eventos do mercado.
import { fopen } from "npm-package-nodejs-utils-lda";

// Gerenciador responsável por persistir e recuperar o estado do simulador.
import { marketStateStore } from "./stateStore.js";

// Logger centralizado para registrar operações e falhas do serviço.
import { logger } from "../utils/logger.js";

// Função utilizada para gravar arquivos JSON.
import { writeJson } from "../data/atomicJsonStore.js";

import {
  hashApiKey,
  authenticateApiKey as authenticateApiKeyService,
  isAdministrator as isAdministratorService,
} from "./authenticationService.js";

import {
  normalizeUsername,
  assertUsernameAvailable,
} from "./accountService.js";

import {
  listAccountsForAdministration as listAccountsForAdministrationService,
  validateAccountAdministrationUpdate,
  validateAccountAdministrationDeletion,
} from "./administrationService.js";

import { validateAndCalculateOrder } from "./orderService.js";

import {
  scheduleNextMarketEvent,
  calculateMarketEvent,
} from "./marketEventService.js";

import {
  generateApiKey,
  registerAccountApiKey,
  ensureAccountApiKeyRegistered,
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
import { account as DomainAccount } from "../../domain/account.js";
import { asset as DomainAsset } from "../../domain/asset.js";
import { event as MarketEvent } from "../../domain/marketEvent.js";
import { history as MarketHistory } from "../../domain/marketHistory.js";
import { marketState as DomainMarketState } from "../../domain/marketState.js";
import { order as DomainOrder } from "../../domain/order.js";
import { portifolio as DomainPortfolio } from "../../domain/portifolio.js";
import { position as DomainPosition } from "../../domain/positions.js";
import { trade as DomainTrade } from "../../domain/trade.js";

// Funções centralizadas para arredondamento e operações monetárias.
// A utilização desses métodos ajuda a reduzir inconsistências de ponto flutuante.
import {
  roundMoney,
  roundAsset,
  addMoney,
  subtractMoney,
  addAsset,
  subtractAsset,
} from "../utils/money.js";

// Resolve o caminho absoluto do catálogo de eventos a partir deste módulo.
const MARKET_EVENTS_FILE = fileURLToPath(
  new URL("../config/market-events.json", import.meta.url),
);

// Carrega os eventos que podem provocar alterações simuladas nos preços.
const MARKET_EVENTS = fopen(MARKET_EVENTS_FILE);

// Valida a estrutura do catálogo antes de permitir a inicialização do serviço.
// Um catálogo inválido interrompe a inicialização para evitar simulações
// baseadas em configurações incompletas ou inconsistentes.
if (
  !Array.isArray(MARKET_EVENTS) ||
  MARKET_EVENTS.length === 0 ||
  MARKET_EVENTS.some(
    (event) =>
      typeof event.category !== "string" ||
      typeof event.title !== "string" ||
      typeof event.description !== "string" ||
      !Number.isFinite(event.minImpact) ||
      !Number.isFinite(event.maxImpact) ||
      event.minImpact >= event.maxImpact,
  )
) {
  throw new Error(`Catálogo de eventos inválido: ${MARKET_EVENTS_FILE}`);
}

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

const toOrderResponse = (order) =>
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
 * Simulador de mercado com carteiras virtuais e ordens de compra e venda.
 *
 * Responsabilidades principais:
 * - Gerenciar o preço e o histórico do ativo simulado.
 * - Criar contas e autenticar chaves de API.
 * - Processar compras e vendas de forma serializada.
 * - Registrar negociações e volumes.
 * - Administrar contas e permissões.
 * - Persistir e restaurar o estado do mercado.
 */
class MarketSimulator {
  /**
   * Inicializa as estruturas de dados do simulador.
   *
   * @param {object} store - Repositório utilizado para persistência.
   */
  constructor(store = marketStateStore) {
    this.store = store;

    // Histórico inicial utilizado antes da recuperação do estado persistido.
    this.history = [
      new MarketHistory({
        assetId: "SIM",
        sequence: 0,
        price: 100,
        updatedAt: new Date().toISOString(),
      }),
    ];

    // Identificador do temporizador responsável por executar os ticks.
    this.interval = null;

    // Contas indexadas pelo identificador único.
    this.accounts = new Map();

    // Negociações mais recentes, destinadas à consulta pública.
    this.recentTrades = [];

    // Volumes acumulados de todas as operações.
    this.totalVolume = 0;
    this.buyVolume = 0;
    this.sellVolume = 0;

    // Fila que serializa operações assíncronas e evita alterações simultâneas
    // conflitantes nos saldos, no histórico e no estado persistido.
    this.operationQueue = Promise.resolve();

    this.synchronizationHandler = null;

    // Informações sobre o evento mais recente e a próxima ocorrência prevista.
    this.latestEvent = null;
    this.events = [];
    this.nextEventAt = null;
  }

  /**
   * Restaura os dados do mercado a partir do estado carregado do repositório.
   *
   * Os registros são filtrados para descartar entradas com formatos básicos
   * inválidos antes de serem utilizados pelo simulador.
   *
   * @param {Record<string, unknown>} state - Estado recuperado do armazenamento.
   * @returns {void}
   */
  initialize(state) {
    // Recupera o histórico de preços e mantém apenas os ticks mais recentes.
    const savedHistory = normalizeMarketHistory(state.marketHistory);

    if (savedHistory) {
      this.history = savedHistory;
    }

    // Recupera as contas, verificando os campos essenciais e o formato do hash.
    const savedAccounts = normalizeMarketAccounts(state.accounts);

    if (savedAccounts) {
      this.accounts = savedAccounts;
    }

    // Recupera as negociações públicas e os volumes acumulados.
    this.recentTrades = Array.isArray(state.recentTrades)
      ? state.recentTrades.slice(0, MAX_PUBLIC_TRADES)
      : [];

    this.totalVolume = Number.isFinite(state.totalVolume)
      ? state.totalVolume
      : 0;

    this.buyVolume = Number.isFinite(state.buyVolume) ? state.buyVolume : 0;
    this.sellVolume = Number.isFinite(state.sellVolume) ? state.sellVolume : 0;

    // Restaura o histórico de eventos decorridos do mercado.
    this.events = Array.isArray(state.marketEvents)
      ? state.marketEvents.map((event) => new MarketEvent(event))
      : Array.isArray(state.events)
        ? state.events.map((event) => new MarketEvent(event))
        : [];

    // Restaura o evento mais recente quando há um título válido.
    this.latestEvent =
      state.latestMarketEvent &&
      typeof state.latestMarketEvent.title === "string"
        ? new MarketEvent(state.latestMarketEvent)
        : this.events[0] || null;

    if (this.latestEvent && this.events.length === 0) {
      this.events.push(new MarketEvent({
        ...this.latestEvent,
        eventId: this.latestEvent.eventId || `ev-${Date.now()}`,
        assetId: "SIM",
      }));
    }

    // Só aceita uma data de próximo evento que possa ser interpretada.
    this.nextEventAt =
      typeof state.nextMarketEventAt === "string" &&
      Number.isFinite(Date.parse(state.nextMarketEventAt))
        ? state.nextMarketEventAt
        : null;
  }

  /**
   * Processa um possível evento de mercado e salva as alterações.
   *
   * O evento pode modificar o preço do ativo de acordo com um impacto
   * percentual aleatório definido pelo catálogo de eventos.
   *
   * @returns {Promise<void>}
   */

  tick() {
    return this.enqueue(async () => {
      if (!this.nextEventAt) this.scheduleNextEvent();

      if (Date.now() < Date.parse(this.nextEventAt)) return;

      const previous = this.history[this.history.length - 1];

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
        account.balance = accountSnapshot.balance;
        account.positionsByAsset = accountSnapshot.positionsByAsset;
        account.history = accountSnapshot.history;
        this.recentTrades = recentTradesSnapshot;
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
    // Evita criar múltiplos temporizadores para a mesma instância.
    if (this.interval) return false;

    if (!this.nextEventAt) this.scheduleNextEvent();

    // A verificação é periódica; o evento só ocorre quando chega o horário
    // registrado em nextEventAt.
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
   * Cada operação começa depois que a anterior termina. Uma falha não bloqueia
   * permanentemente a fila, embora continue sendo propagada a quem solicitou
   * a operação original.
   *
   * @param {() => Promise<unknown>} operation - Operação assíncrona.
   * @returns {Promise<unknown>} Resultado da operação.
   */
  enqueue(operation) {
    const result = this.operationQueue.then(operation);

    // Recupera a fila para permitir a execução de tarefas posteriores,
    // sem ocultar o erro da Promise retornada ao solicitante atual.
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
    // O cadastro público sempre cria contas sem privilégios administrativos.
    return this.createAccountWithRole(input, false);
  }

  /**
   * Cria uma conta com o papel definido pelo sistema chamador.
   *
   * A chave secreta é retornada uma única vez, enquanto somente seu hash
   * é mantido no objeto persistido.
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
   * A chave anterior deixa de autenticar quando a nova é persistida.
   *
   * @param {string} accountId - Identificador da conta.
   * @returns {Promise<{ account: object, apiKey: string }>}
   */
  rotateApiKey(accountId) {
    return this.enqueue(async () => {
      const account = this.accounts.get(accountId);

      if (!account)
        throw Object.assign(new Error("Conta não encontrada."), {
          statusCode: 404,
        });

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
   * O método público serializa a operação para evitar que chamadas simultâneas
   * criem ou alterem a conta administrativa ao mesmo tempo.
   *
   * @param {string | undefined} apiKey - Chave opcional fornecida pelo ambiente.
   * @returns {Promise<{ accountId: string, created: boolean, apiKey: string | null }>}
   */
  ensureAdministrator(apiKey) {
    return this.enqueue(() => this.ensureAdministratorNow(apiKey));
  }

  /**
   * Cria ou recupera a conta administrativa do sistema.
   *
   * A conta administrativa é criada apenas uma vez e preservada entre
   * reinicializações. A chave de API é registrada no armazenamento
   * criptografado (`apiKeyStore`) da biblioteca apenas quando a conta é
   * criada ou quando um novo token válido é fornecido explicitamente.
   *
   * @param {string | undefined} apiKey - Credencial opcional de implantação.
   * @returns {Promise<{ accountId: string, created: boolean, apiKey: string | null }>}
   */
  async ensureAdministratorNow(apiKey) {
    // Só considera como credencial fornecida um valor com tamanho mínimo.
    const suppliedToken =
      typeof apiKey === "string" && apiKey.length >= 40 ? apiKey : null;

    const keyHash = suppliedToken ? hashApiKey(suppliedToken) : null;

    // Primeiro procura uma conta que corresponda à chave configurada.
    // Caso não encontre (ou não haja chave configurada), reutiliza a
    // conta administrativa do sistema existente para evitar recriação.
    let account =
      (keyHash
        ? [...this.accounts.values()].find(
            (candidate) => candidate.keyHash === keyHash,
          )
        : null) ||
      [...this.accounts.values()].find(
        (candidate) => candidate.isSystemAdmin === true,
      );

    let created = false;
    let changed = false;
    let resolvedApiKey = null;
    let rotationRollback = null;

    if (!account) {
      // Reutiliza a chave configurada ou gera uma nova chave aleatória.
      const generatedToken = suppliedToken || generateApiKey();

      // Evita conflitos com nomes de usuários já cadastrados.
      let username = "system_admin";
      let suffix = 1;

      while (
        [...this.accounts.values()].some(
          (candidate) => candidate.username?.toLowerCase() === username,
        )
      ) {
        suffix += 1;
        username = `system_admin_${suffix}`;
      }

      // Cria a conta administrativa com saldo virtual inicial.
      account = new DomainAccount({
        accountId: randomUUID(),
        username,
        keyHash: hashApiKey(generatedToken),
        isAdmin: true,
        isSystemAdmin: true,
        balance: INITIAL_VIRTUAL_BALANCE,
        assetBalance: 0,
        averagePrice: 0,
        positions: [],
        positionsByAsset: {},
        watchedAssetIds: ["SIM"],
        favoriteAssetIds: ["SIM"],
        history: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      registerAccountApiKey(account, generatedToken);
      this.accounts.set(account.accountId, account);
      created = true;
      resolvedApiKey = generatedToken;
    } else {
      if (!account.isAdmin) {
        // Corrige o papel caso a conta localizada ainda não seja administradora.
        account.isAdmin = true;
        changed = true;
      }

      // Marca a conta como administradora gerenciada pelo sistema.
      if (!account.isSystemAdmin) {
        account.isSystemAdmin = true;
        changed = true;
      }

      if (suppliedToken) {
        if (account.keyHash !== keyHash) {
          // Atualiza a chave apenas quando um novo token válido é informado explicitamente.
          const rotated = rotateAccountApiKey(account, suppliedToken);
          rotationRollback = {
            previousHash: rotated.previousHash,
            newApiKey: rotated.apiKey,
            previousActiveKeyIds: rotated.previousActiveKeyIds,
          };
          resolvedApiKey = rotated.apiKey;
          changed = true;
        } else {
          // Garante que a chave já configurada também exista no apiKeyStore.
          ensureAccountApiKeyRegistered(account, suppliedToken);
        }
      }
    }

    // Evita gravações desnecessárias quando nenhum dado foi alterado.
    if (created || changed) {
      try {
        await this.persist();
      } catch (error) {
        if (created) {
          this.accounts.delete(account.accountId);
          unregisterAccountApiKey(resolvedApiKey);
        } else if (rotationRollback) {
          restoreAccountApiKey(account, rotationRollback.previousHash, {
            newApiKey: rotationRollback.newApiKey,
            previousActiveKeyIds: rotationRollback.previousActiveKeyIds,
          });
        }
        throw error;
      }
    }

    // Guarda uma cópia em memória para permitir recuperar a conta administrativa
    // caso uma restauração de backup remova o registro do sistema.
    this.recoveryAdministrator = {
      ...account,
      history: account.history.map((trade) => ({ ...trade })),
    };

    logger.info("admin.ready", { accountId: account.accountId, created });

    return { accountId: account.accountId, created, apiKey: resolvedApiKey };
  }
  /**
   * Retorna os dados públicos de uma conta, incluindo saldo, posições,
   * valorização dos ativos e resultados financeiros.
   *
   * O hash da chave de API e outros campos internos não são incluídos
   * na resposta, garantindo que informações sensíveis não sejam expostas.
   *
   * @param {string} accountId - ID único da conta.
   * @returns {object | null} Dados públicos da conta ou null caso ela não exista.
   */
  getAccount(accountId, {
    positionsLimit = Infinity,
    positionsOffset = 0,
    assetId = null,
  } = {}) {
    // Recupera a conta pelo identificador informado.
    const account = this.accounts.get(accountId);

    // Interrompe a execução caso a conta não seja encontrada.
    if (!account) return null;

    // Obtém a cotação mais recente do ativo.
    const currentPrice = this.history[this.history.length - 1].price;

    // Inicializa o objeto que armazenará as posições agrupadas por ativo.
    const offset = Number.isSafeInteger(positionsOffset) && positionsOffset > 0
      ? positionsOffset
      : 0;
    const limit = Number.isSafeInteger(positionsLimit) && positionsLimit >= 0
      ? positionsLimit
      : Infinity;
    const assetFilter = typeof assetId === "string" && assetId
      ? assetId
      : null;
    const assetPositionGroups = Object.entries(account.positionsByAsset || {})
      .filter(([positionAssetId]) => !assetFilter || positionAssetId === assetFilter);
    const totalPositionCount =
      (!assetFilter || assetFilter === "SIM" ? (account.positions || []).length : 0)
      + assetPositionGroups.reduce(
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

    const accountPositions = !assetFilter || assetFilter === "SIM"
      ? selectPositionPage(account.positions || [])
      : [];
    const positionsByAsset = {};

    // Percorre todas as posições agrupadas por identificador de ativo.
    for (const [positionAssetId, position] of assetPositionGroups) {
      positionsByAsset[positionAssetId] = {
        // Quantidade total do ativo mantida na conta.
        quantity: position.quantity,

        // Preço médio de aquisição do ativo.
        averagePrice: position.averagePrice,

        // Lucro realizado acumulado, utilizando zero como valor padrão.
        realizedProfit: position.realizedProfit || 0,

        // Processa individualmente cada lote de aquisição do ativo.
        positions: selectPositionPage(position.positions || []).map((lot) => {
          // Calcula o valor atual do lote.
          // Para o ativo SIM, utiliza a cotação atual; para os demais,
          // mantém o preço de compra como referência de valorização.
          const value = roundMoney(
            lot.quantity * (positionAssetId === "SIM" ? currentPrice : lot.buyPrice),
          );

          // Calcula o custo total de aquisição do lote.
          const cost = roundMoney(lot.quantity * lot.buyPrice);

          return {
            // Preserva todas as propriedades originais do lote.
            ...lot,

            // Valor financeiro calculado do lote.
            currentValue: value,

            // Diferença entre o valor atual e o custo de aquisição.
            profit: roundMoney(value - cost),

            // Classifica o resultado financeiro do lote.
            status: value > cost ? "PROFIT" : value < cost ? "LOSS" : "EVEN",
          };
        }),
      };
    }

    // Processa as posições individuais da conta.
    const positions = accountPositions.map((pos) => {
      // Calcula o valor atual da posição com base na cotação vigente.
      const currentValue = roundMoney(pos.quantity * currentPrice);

      // Calcula o custo total de aquisição da posição.
      const totalCost = roundMoney(pos.quantity * pos.buyPrice);

      // Calcula o lucro ou prejuízo financeiro da posição.
      const profit = roundMoney(currentValue - totalCost);

      // Calcula o percentual de rentabilidade em relação ao custo inicial.
      // Evita divisão por zero quando não existe custo de aquisição.
      const profitPercent =
        totalCost > 0
          ? Number((((currentValue - totalCost) / totalCost) * 100).toFixed(2))
          : 0;

      return {
        // Identificador único da posição.
        positionId: pos.positionId,

        // Identificador da ordem responsável pela aquisição.
        orderId: pos.orderId,

        // Preço unitário de compra.
        buyPrice: pos.buyPrice,

        // Quantidade atual de unidades mantidas.
        quantity: pos.quantity,

        // Quantidade original adquirida.
        initialQuantity: pos.initialQuantity,

        // Custo total de aquisição.
        totalCost,

        // Valor financeiro atualizado da posição.
        currentValue,

        // Resultado financeiro da posição.
        profit,

        // Rentabilidade percentual da posição.
        profitPercent,

        // Classificação do resultado financeiro.
        status: profit > 0 ? "PROFIT" : profit < 0 ? "LOSS" : "EVEN",

        // Data e horário de criação da posição.
        createdAt: pos.createdAt,
      };
    });

    // Retorna exclusivamente os dados públicos da conta.
    return {
      // Identificador único da conta.
      accountId: account.accountId,

      // Nome de usuário, utilizando o ID como alternativa
      // caso o nome não esteja definido ou seja inválido.
      username:
        typeof account.username === "string" && account.username.trim()
          ? account.username
          : account.accountId,

      // Indica se a conta possui privilégios administrativos.
      isAdmin: account.isAdmin === true,

      // Saldo financeiro disponível na conta.
      balance: account.balance,

      // Quantidade total de ativos mantidos na conta.
      assetBalance: account.assetBalance,

      // Preço médio geral de aquisição, utilizando zero como padrão.
      averagePrice: account.averagePrice || 0,

      // Cotação mais recente do ativo.
      currentPrice,

      // Estimativa do valor de venda de todos os ativos
      // considerando a cotação atual.
      estimatedSaleValue: roundMoney(account.assetBalance * currentPrice),

      // Lista de ativos monitorados pela conta.
      // Remove identificadores duplicados e utiliza SIM como padrão.
      watchedAssetIds: Array.isArray(account.watchedAssetIds)
        ? [...new Set(account.watchedAssetIds)]
        : ["SIM"],

      // Lista de ativos favoritos da conta.
      // Remove identificadores duplicados e utiliza SIM como padrão.
      favoriteAssetIds: Array.isArray(account.favoriteAssetIds)
        ? [...new Set(account.favoriteAssetIds)]
        : ["SIM"],

      // Posições individuais com seus respectivos resultados financeiros.
      positions,

      // Posições agrupadas por identificador de ativo.
      positionsByAsset,
      positionsPagination: {
        offset,
        limit: Number.isFinite(limit) ? limit : totalPositionCount,
        total: totalPositionCount,
        hasMore: offset + limit < totalPositionCount,
        assetId: assetFilter,
      },
    };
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

  updateWatchlist(accountId, input = {}) {
    return this.enqueue(async () => {
      const account = this.accounts.get(accountId);
      if (!account)
        throw Object.assign(new Error("Conta não encontrada."), {
          statusCode: 404,
        });

      const normalizeAssetIds = (value) => {
        if (!Array.isArray(value)) return null;
        const ids = value
          .filter((assetId) => typeof assetId === "string")
          .map((assetId) => assetId.trim())
          .filter(Boolean);
        return [...new Set(ids)].slice(0, 50);
      };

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
          if (!(await this.store.repository.getAsset(assetId))) {
            throw Object.assign(
              new Error(`Ticker não encontrado: ${assetId}.`),
              { statusCode: 404 },
            );
          }
        }
        account.watchedAssetIds = watched;
      }
      if (favorites) {
        for (const assetId of favorites) {
          if (!(await this.store.repository.getAsset(assetId))) {
            throw Object.assign(
              new Error(`Ticker não encontrado: ${assetId}.`),
              { statusCode: 404 },
            );
          }
        }
        account.favoriteAssetIds = favorites;
      }
      await this.persist();
      return this.getAccount(accountId);
    });
  }

  getPortfolioSummary(accountId) {
    return this.enqueue(async () => {
      const account = this.accounts.get(accountId);
      if (!account)
        throw Object.assign(new Error("Conta não encontrada."), {
          statusCode: 404,
        });

      const assets = await this.store.repository.getAssets();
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
          asset.operationalStatus === "active" &&
          asset.dataSource === "simulated";
        const currentPrice = quoteAvailable
          ? roundMoney(asset.currentPrice)
          : null;
        const costBasis = (position.positions || []).reduce(
          (sum, lot) => addMoney(sum, lot.totalCost),
          0,
        );
        const marketValue =
          currentPrice === null
            ? 0
            : roundMoney(position.quantity * currentPrice);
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
        accountId,
        balance,
        allocatedCapital,
        totalEquity,
        realizedProfit: roundMoney(realizedProfit),
        unrealizedProfit: roundMoney(unrealizedProfit),
        openPositionCount: byTicker.filter((ticker) => ticker.quantity > 0)
          .length,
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
    });
  }

  /**
   * Retorna o histórico de negociações de uma conta.
   *
   * @param {string} accountId - ID da conta.
   * @returns {object[] | null}
   */
  getAccountHistory(accountId) {
    const account = this.accounts.get(accountId);
    if (!account) return null;

    // Copia os registros para evitar expor diretamente o array interno.
    return account.history.map(toOrderResponse);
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
   * BUY:
   * - Recebe o valor monetário em quoteAmount.
   * - Deduz o saldo em USD e acrescenta unidades do ativo.
   *
   * SELL:
   * - Recebe a quantidade do ativo em assetAmount.
   * - Deduz o ativo e acrescenta o valor monetário ao saldo.
   *
   * As operações atualizam o preço global, o histórico, os volumes e as
   * negociações públicas. Tudo é executado dentro da fila de operações.
   *
   * @param {string} accountId - Conta que executará a ordem.
   * @param {{ side: string, quoteAmount?: number, assetAmount?: number }} input
   * @returns {Promise<{ order: object, account: object, market: object }>}
   */

  placeOrder(accountId, input) {
    return this.enqueue(async () => {
      const account = this.accounts.get(accountId);

      if (!account)
        throw Object.assign(new Error("Conta não encontrada."), {
          statusCode: 404,
        });

      const requestedAssetId =
        typeof input.assetId === "string" && input.assetId.trim()
          ? input.assetId.trim()
          : "SIM";

      if (requestedAssetId !== "SIM") {
        const asset = await this.store.repository.getAsset(requestedAssetId);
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
          if (
            !account.positionsByAsset ||
            !account.positionsByAsset[requestedAssetId]
          ) {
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
        const existing = account.positionsByAsset[requestedAssetId] || new DomainPortfolio({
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
        const recentTradesSnapshot = this.recentTrades;
        const timestamp = new Date().toISOString();
        const orderId = randomUUID();
        let realizedProfit = 0;

        if (side === "BUY") {
          account.balance = subtractMoney(account.balance, total);
          existing.quantity = addAsset(existing.quantity, amount);
          existing.positions.push(new DomainPosition({
            positionId: randomUUID(),
            orderId,
            assetId: requestedAssetId,
            buyPrice: currentPrice,
            quantity: amount,
            initialQuantity: amount,
            totalCost: total,
            createdAt: timestamp,
          }));
          existing.averagePrice = roundMoney(
            existing.positions.reduce(
              (sum, position) => sum + position.totalCost,
              0,
            ) / existing.quantity,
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
            position.totalCost = roundMoney(
              position.quantity * position.buyPrice,
            );
            remaining = subtractAsset(remaining, sold);
          }
          existing.positions = existing.positions.filter(
            (position) => position.quantity > 0,
          );
          existing.quantity = subtractAsset(existing.quantity, amount);
          realizedProfit = roundMoney(total - costSold);
          existing.realizedProfit = roundMoney(
            existing.realizedProfit + realizedProfit,
          );
          if (existing.quantity <= 0) {
            existing.quantity = 0;
            existing.averagePrice = 0;
            existing.positions = [];
          } else {
            existing.averagePrice = roundMoney(
              existing.positions.reduce(
                (sum, position) => sum + position.totalCost,
                0,
              ) / existing.quantity,
            );
          }
        }
        account.positionsByAsset[requestedAssetId] = existing;

        const signedImpact = 0;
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
            typeof input.clientOrderId === "string"
              ? input.clientOrderId
              : null,
          realizedProfit: side === "SELL" ? realizedProfit : 0,
          impactPercent: 0,
          accountId: account.accountId,
          username: account.username,
          createdAt: timestamp,
          updatedAt: timestamp,
        });

        account.history = [order, ...account.history].slice(
          0,
          MAX_ACCOUNT_HISTORY,
        );
        this.recentTrades = [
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
          ...this.recentTrades,
        ].slice(0, MAX_PUBLIC_TRADES);

        await this.persist();
        return {
          order: toOrderResponse(order),
          account: this.getAccount(accountId),
          market: this.getStatus(),
        };
      }

      // Utiliza o último preço registrado como referência para a negociação.
      const current = this.history[this.history.length - 1];

      // Valida a ordem e calcula a quantidade e o valor total.
      const { amount, total, selectedPosition } = validateAndCalculateOrder(
        account,
        input,
        current.price,
      );

      // Estima o impacto da ordem sobre o preço em função do valor negociado.
      const notional = total;
      const impactPercent = Math.min(
        MAX_ORDER_IMPACT_PERCENT,
        (notional / REFERENCE_LIQUIDITY_USD) * MAX_ORDER_IMPACT_PERCENT,
      );

      // Compras aumentam o preço; vendas reduzem o preço.
      const signedImpact =
        input.side === "BUY" ? impactPercent : -impactPercent;

      const updatedPrice = Number(
        Math.max(0.01, current.price * (1 + signedImpact / 100)).toFixed(2),
      );

      const timestamp = new Date().toISOString();

      // Monta o registro da ordem executada.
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

      // Guarda o estado anterior para permitir rollback em caso de falha.
      const accountBefore = {
        ...account,
        positions: Array.isArray(account.positions)
          ? account.positions.map((p) => new DomainPosition(p))
          : [],
        history: account.history,
      };
      const historyBefore = this.history;
      const tradesBefore = this.recentTrades;
      const volumesBefore = [this.totalVolume, this.buyVolume, this.sellVolume];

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

        // Recalcula o preço médio ponderado da posição total.
        const totalCost = account.positions.reduce(
          (sum, p) => sum + p.totalCost,
          0,
        );
        account.averagePrice =
          account.assetBalance > 0
            ? roundMoney(totalCost / account.assetBalance)
            : 0;

        this.buyVolume = addMoney(this.buyVolume, total);
        order.positionId = newPosition.positionId;
        order.buyPrice = newPosition.buyPrice;
      } else {
        // Na venda, o valor recebido volta ao saldo monetário.
        account.balance = addMoney(account.balance, total);
        this.sellVolume = addMoney(this.sellVolume, total);

        let realizedProfit = 0;
        let soldPositionId = null;
        let soldBuyPrice = null;

        if (selectedPosition) {
          soldPositionId = selectedPosition.positionId;
          soldBuyPrice = selectedPosition.buyPrice;
          const costOfSold = roundMoney(amount * selectedPosition.buyPrice);
          realizedProfit = roundMoney(total - costOfSold);

          selectedPosition.quantity = subtractAsset(
            selectedPosition.quantity,
            amount,
          );
          selectedPosition.totalCost = roundMoney(
            selectedPosition.quantity * selectedPosition.buyPrice,
          );

          account.positions = (account.positions || []).filter(
            (p) => p.quantity > 0,
          );
        } else {
          let remainingToSell = amount;
          let totalCostOfSold = 0;

          if (
            Array.isArray(account.positions) &&
            account.positions.length > 0
          ) {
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

        // Zera ou recalcula o preço médio quando posições forem liquidadas
        if (
          account.assetBalance <= 0 ||
          !Array.isArray(account.positions) ||
          account.positions.length === 0
        ) {
          account.assetBalance = 0;
          account.averagePrice = 0;
          account.positions = [];
        } else {
          const totalCost = account.positions.reduce(
            (sum, p) => sum + p.totalCost,
            0,
          );
          account.averagePrice = roundMoney(totalCost / account.assetBalance);
        }

        order.positionId = soldPositionId;
        order.buyPrice = soldBuyPrice;
        order.realizedProfit = realizedProfit;
        order.realizedProfitPercent =
          total > 0 && total - realizedProfit > 0
            ? Number(
                ((realizedProfit / (total - realizedProfit)) * 100).toFixed(2),
              )
            : 0;
      }

      // Atualiza o histórico individual da conta.
      account.history = [order, ...account.history].slice(
        0,
        MAX_ACCOUNT_HISTORY,
      );

      this.totalVolume = addMoney(this.totalVolume, total);

      // Atualiza o histórico global de preços.
      this.history = [
        ...this.history,
        new MarketHistory({
          assetId: current.assetId || "SIM",
          sequence: current.sequence + 1,
          price: updatedPrice,
          updatedAt: timestamp,
        }),
      ].slice(-50);

      // Publica o resumo da negociação.
      this.recentTrades = [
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
        ...this.recentTrades,
      ].slice(0, MAX_PUBLIC_TRADES);

      try {
        // Persiste conjuntamente os saldos, o histórico e as ordens.
        await this.persist();
      } catch (error) {
        // Restaura os dados anteriores se a persistência falhar.
        if (!error.syncConflict) {
          this.accounts.set(accountId, new DomainAccount(accountBefore));
          this.history = historyBefore;
          this.recentTrades = tradesBefore;
          [this.totalVolume, this.buyVolume, this.sellVolume] = volumesBefore;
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
        account: this.getAccount(accountId),
        market: this.getStatus(),
      };
    });
  }

  /**
   * Exporta uma cópia do estado completo do mercado para backup ou auditoria.
   *
   * Também gera campos legados para manter compatibilidade com consumidores
   * que ainda esperam o formato antigo do resumo de negociações.
   *
   * @returns {Promise<object>} Snapshot exportável do mercado.
   */
  async getBackupSnapshot() {
    const snapshot = await this.store.repository.loadFullMarketState();

    return {
      backupVersion: 2,
      exportedAt: new Date().toISOString(),
      ...snapshot,

      // Converte os registros de negociação para o formato legado.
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

      // Mantém os campos de volume e evento disponíveis para clientes antigos.
      totalVolume: snapshot.marketState?.totalVolume ?? 0,
      buyVolume: snapshot.marketState?.buyVolume ?? 0,
      sellVolume: snapshot.marketState?.sellVolume ?? 0,
      latestMarketEvent: snapshot.marketState?.latestMarketEvent ?? null,
      nextMarketEventAt: snapshot.marketState?.nextMarketEventAt ?? null,
    };
  }

  /**
   * Restaura o estado do mercado a partir de um objeto de backup.
   *
   * Antes da restauração, tenta criar um backup de segurança do estado atual.
   * Backups antigos podem ser convertidos para o formato completo esperado
   * pelo repositório.
   *
   * @param {Record<string, any>} backupData - Conteúdo JSON do backup.
   * @returns {Promise<{ accountsCount: number, historyTicksCount: number, tradesCount: number, currentPrice: number, safetyBackupFile: string }>}
   */
  restoreFromBackup(backupData) {
    // Serializa a restauração em relação às demais operações do simulador.
    return this.enqueue(async () => {
      // A raiz do backup precisa ser um objeto JSON, não um array ou null.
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

      // Exige pelo menos uma estrutura reconhecida para continuar.
      if (!hasHistory && !hasAccounts && !backupData.marketState) {
        throw Object.assign(
          new Error(
            "O arquivo de backup não contém dados reconhecíveis de histórico, contas ou estado.",
          ),
          { statusCode: 400 },
        );
      }

      // Cria um backup de segurança do estado atual antes da substituição.
      // A falha dessa gravação é ignorada pelo comportamento original do código.
      const currentSnapshot = await this.getBackupSnapshot();
      const backupDir = path.join(this.store.dataDir, "backups");
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const safetyBackupPath = path.join(
        backupDir,
        `market-state.pre-restore-${timestamp}.json`,
      );

      await writeJson(safetyBackupPath, currentSnapshot).catch(() => {});

      // Identifica backups que contêm todas as coleções exigidas pelo formato
      // completo utilizado pelo repositório.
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

      let snapshotToRestore = backupData;

      if (!completeSnapshot) {
        // Backups antigos não continham todas as coleções.
        // Para convertê-los, são necessários contas e histórico não vazio.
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

        // Usa o último tick como referência para o preço atual.
        const latestTick = new MarketHistory({
          assetId: "SIM",
          ...backupData.marketHistory.at(-1),
        });

        // Converte negociações antigas para o modelo de dados atual.
        const trades = (
          Array.isArray(backupData.recentTrades) ? backupData.recentTrades : []
        ).map((trade) => new DomainTrade({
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
        }));

        // Monta um snapshot compatível com o formato completo do repositório.
        // As coleções ausentes no backup antigo são inicializadas explicitamente.
        snapshotToRestore = {
          accounts: backupData.accounts.map(
            ({ assetBalance, averagePrice, history, ...accountData }) =>
              new DomainAccount(accountData),
          ),

          // O formato legado utiliza um único ativo simulado, identificado por SIM.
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

          // Transforma os saldos de ativo das contas em posições de carteira.
          portfolios: backupData.accounts.map((account) => new DomainPortfolio({
            accountId: account.accountId,
            assetId: "SIM",
            quantity: account.assetBalance || 0,
            averagePrice: account.averagePrice || 0,
            updatedAt: account.updatedAt || latestTick.updatedAt,
          })),

          // Reconstrói as ordens a partir das negociações disponíveis.
          orders: trades.map((trade) => new DomainOrder({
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
          })),

          trades,

          // Acrescenta o identificador do ativo aos ticks antigos.
          marketHistory: backupData.marketHistory.map((tick) => new MarketHistory({
            assetId: "SIM",
            ...tick,
          })),

          // Reconstitui o catálogo de eventos usando o último evento conhecido.
          marketEvents: backupData.latestMarketEvent
            ? [
                new MarketEvent({
                  ...backupData.latestMarketEvent,
                  eventId: backupData.latestMarketEvent.eventId || `ev-${Date.now()}`,
                  assetId: "SIM",
                  occurredAt:
                    backupData.latestMarketEvent.occurredAt ||
                    latestTick.updatedAt,
                }),
              ]
            : [],

          // Reconstrói o resumo do estado do mercado.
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
      }

      // Substitui o snapshot completo no repositório.
      await this.store.repository.replaceFullSnapshot(snapshotToRestore);

      // Recarrega os dados persistidos para sincronizar o estado em memória.
      const reloaded = await this.store.load();
      this.initialize(reloaded);

      // Se o backup não contiver a conta administrativa do sistema, tenta
      // restaurar a cópia de recuperação mantida durante a inicialização.
      if (
        this.recoveryAdministrator &&
        ![...this.accounts.values()].some(
          (account) => account.isSystemAdmin === true,
        )
      ) {
        this.accounts.set(
          this.recoveryAdministrator.accountId,
          this.recoveryAdministrator,
        );

        await this.persist();
      }

      /*
       * Implementação antiga de restauração mantida como referência.
       * Este bloco não é executado porque está dentro de um comentário.
       *
       * A lógica anterior salvava diretamente o estado legado ou completo,
       * enquanto a implementação atual normaliza os dados e utiliza
       * replaceFullSnapshot para substituir as coleções.
       */

      logger.info("backup.restored", {
        accountsCount: this.accounts.size,
        historyTicks: this.history.length,
        currentPrice: this.history[this.history.length - 1]?.price,
      });

      // Retorna um resumo para a interface administrativa ou para a API.
      return {
        accountsCount: this.accounts.size,
        historyTicksCount: this.history.length,
        tradesCount: this.recentTrades.length,
        currentPrice: this.history[this.history.length - 1]?.price,
        safetyBackupFile: safetyBackupPath,
      };
    });
  }

  /**
   * Retorna o estado público atual do mercado.
   *
   * Inclui o preço mais recente, o histórico limitado, as negociações públicas,
   * os volumes acumulados e os metadados do evento de mercado.
   *
   * @returns {{
   *   currentPrice: number,
   *   sequence: number,
   *   updatedAt: string,
   *   history: Array<{ sequence: number, price: number, updatedAt: string }>,
   *   recentTrades: Array<object>,
   *   volume: { total: number, buys: number, sells: number },
   *   latestEvent: object | null,
   *   events: Array<object>,
   *   nextEventAt: string | null
   * }}
   */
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

  getStatus() {
    // O último elemento representa o preço vigente do simulador.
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

      // Retorna cópias para não expor diretamente os arrays internos.
      history: this.history.map(({ sequence, price, updatedAt }) => ({
        sequence,
        price,
        updatedAt,
      })),
      recentTrades: this.recentTrades.map((trade) => ({ ...trade })),

      // Agrupa os volumes para facilitar o consumo pela interface.
      volume,

      // Indicadores técnicos pré-processados no servidor (para IA e cliente web)
      indicators: this.getIndicators(30),

      // Retorna uma cópia do último evento e de todos os eventos decorridos.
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

// Exporta a instância compartilhada utilizada pela aplicação.
export const marketSimulator = new MarketSimulator();

// Exporta a classe para testes automatizados ou criação de instâncias isoladas.
export { MarketSimulator };
