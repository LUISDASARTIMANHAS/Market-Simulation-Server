import { money, request } from '/src/js/common.js';
import { renderSparkline } from '/src/js/chartEngine.js';

/**
 * Gera um identificador único para evitar envio duplicado de ordens.
 * @returns {string}
 */
export function createClientOrderId() {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `order-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Retorna os lotes em custódia de um ativo específico da conta.
 * @param {object} account
 * @param {string} assetId
 * @returns {object[]}
 */
export function getAssetPositions(account, assetId) {
  if (!account) return [];
  return assetId === 'SIM'
    ? (account.positions || [])
    : (account.positionsByAsset?.[assetId]?.positions || []);
}

/**
 * Retorna a quantidade total disponível para um ativo específico da conta.
 * @param {object} account
 * @param {string} assetId
 * @returns {number}
 */
export function getAssetQuantity(account, assetId) {
  if (!account) return 0;
  return assetId === 'SIM'
    ? (account.assetBalance || 0)
    : (account.positionsByAsset?.[assetId]?.quantity || 0);
}

/**
 * Carrega os tickers negociáveis e sincroniza o seletor com a URL (?assetId=).
 * @param {HTMLSelectElement | null} selectElement
 * @param {string} currentAssetId
 * @param {{ applyQueryParam?: boolean }} [options]
 * @returns {Promise<{ assetId: string, tickers: object[] }>}
 */
export async function loadSelectableTickers(selectElement, currentAssetId, options = {}) {
  const { applyQueryParam = false } = options;
  const tickers = await request('/market/tickers');
  const list = Array.isArray(tickers) ? tickers : [];

  let resolvedAssetId = currentAssetId || 'SIM';
  if (applyQueryParam) {
    const requestedAssetId = new URLSearchParams(window.location.search).get('assetId');
    if (requestedAssetId && list.some((ticker) => ticker.assetId === requestedAssetId)) {
      resolvedAssetId = requestedAssetId;
    }
  }

  if (selectElement) {
    selectElement.replaceChildren();
    for (const ticker of list) {
      const option = document.createElement('option');
      option.value = ticker.assetId;
      option.textContent = `${ticker.symbol} - ${ticker.name}`;
      option.disabled = ticker.operationalStatus !== 'active';
      selectElement.append(option);
    }
    if (list.some((ticker) => ticker.assetId === resolvedAssetId)) {
      selectElement.value = resolvedAssetId;
    }
  }

  return { assetId: resolvedAssetId, tickers: list };
}

/**
 * Consulta a cotação e os indicadores de um ativo e atualiza os elementos visuais.
 * @param {string} assetId
 * @param {{ priceEl?: Element | null, deltaEl?: Element | null, sparklineEl?: HTMLCanvasElement | null }} elements
 * @returns {Promise<number | null>}
 */
export async function loadMarketQuote(assetId, { priceEl, deltaEl, sparklineEl }) {
  let market;
  if (assetId === 'SIM') {
    market = await request('/market/status');
  } else {
    const runtime = await request(`/market/runtime/${encodeURIComponent(assetId)}`);
    market = {
      currentPrice: runtime.currentPrice,
      indicators: runtime.indicators,
      history: runtime.history,
    };
  }

  if (!market?.currentPrice) return null;

  if (priceEl) priceEl.textContent = money(market.currentPrice);

  const ind = market.indicators;
  if (ind) {
    const isUp = ind.changePercent >= 0;
    if (deltaEl) {
      deltaEl.textContent = `${isUp ? '+' : ''}${ind.changePercent}%`;
      deltaEl.className = `trade-price-delta ${isUp ? 'positive' : 'negative'}`;
    }
    if (sparklineEl && Array.isArray(market.history) && market.history.length >= 2) {
      const prices = market.history.slice(-20).map((tick) => tick.price);
      renderSparkline(sparklineEl, prices, isUp);
    }
  }

  return market.currentPrice;
}

/**
 * Propaga o ativo selecionado para os links de subnavegação entre Carteira, Compra e Venda.
 * @param {string} assetId
 * @returns {void}
 */
export function syncWalletSubnavLinks(assetId) {
  document.querySelectorAll('[data-wallet-subnav-link]').forEach((link) => {
    const basePath = link.dataset.baseHref || link.getAttribute('href').split('?')[0];
    link.dataset.baseHref = basePath;
    link.href = assetId && assetId !== 'SIM'
      ? `${basePath}?assetId=${encodeURIComponent(assetId)}`
      : basePath;
  });
}
