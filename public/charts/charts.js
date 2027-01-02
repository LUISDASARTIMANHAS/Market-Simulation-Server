import { money, formatTime, request, showFeedback, setConnectionState } from '/src/js/common.js';
import { AdvancedMarketChart, renderSparkline } from '/src/js/chartEngine.js';

const elements = {
  feedback: document.querySelector('#feedback'),
  chartAssetTitle: document.querySelector('#chart-asset-title'),
  chartAssetSelect: document.querySelector('#chart-asset-select'),
  mainChartPanel: document.querySelector('.main-chart-panel'),
  price: document.querySelector('#current-price'),
  priceChange: document.querySelector('#price-change'),
  sequence: document.querySelector('#sequence'),
  updatedAt: document.querySelector('#updated-at'),
  statLow: document.querySelector('#stat-low'),
  statHigh: document.querySelector('#stat-high'),
  statVolatility: document.querySelector('#stat-volatility'),
  statRsi: document.querySelector('#stat-rsi'),
  statTrend: document.querySelector('#stat-trend'),
  chartCanvas: document.querySelector('#price-chart'),
  chartTooltip: document.querySelector('#chart-tooltip'),
  legendSma9: document.querySelector('#legend-sma9'),
  legendSma21: document.querySelector('#legend-sma21'),
  legendBollinger: document.querySelector('#legend-bollinger'),
  legendRsi: document.querySelector('#legend-rsi'),
  tradeBuyLink: document.querySelector('#trade-buy-link'),
  categoryFilter: document.querySelector('#charts-category-filter'),
  searchInput: document.querySelector('#charts-search'),
  sparklinesGrid: document.querySelector('#sparklines-grid'),
};

let chartInstance = null;
let selectedAssetId = new URLSearchParams(window.location.search).get('assetId') || 'SIM';
let marketTickers = [];
const runtimeCache = new Map();
let refreshMainInProgress = false;
let refreshSparklinesInProgress = false;

if (elements.chartCanvas) {
  chartInstance = new AdvancedMarketChart(elements.chartCanvas, elements.chartTooltip);
}

function setupToolbarEvents() {
  document.querySelectorAll('#timeframe-buttons .btn-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#timeframe-buttons .btn-tool').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (chartInstance) chartInstance.setTimeframe(btn.getAttribute('data-tf'));
    });
  });

  document.querySelectorAll('#chart-type-buttons .btn-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chart-type-buttons .btn-tool').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (chartInstance) chartInstance.setChartType(btn.getAttribute('data-type'));
    });
  });

  document.querySelectorAll('#indicator-buttons .btn-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ind = btn.getAttribute('data-indicator');
      btn.classList.toggle('active');
      if (chartInstance) {
        chartInstance.toggleIndicator(ind);
        updateLegendVisibility();
      }
    });
  });
}

function updateLegendVisibility() {
  if (!chartInstance) return;
  const ind = chartInstance.indicators;
  if (elements.legendSma9) elements.legendSma9.hidden = !ind.sma;
  if (elements.legendSma21) elements.legendSma21.hidden = !ind.sma;
  if (elements.legendBollinger) elements.legendBollinger.hidden = !ind.bollinger;
  if (elements.legendRsi) elements.legendRsi.hidden = !ind.rsi;
}

function renderServerIndicators(indicators) {
  if (!indicators) return;

  if (elements.priceChange) {
    const isUp = indicators.change >= 0;
    elements.priceChange.className = `price-change-pill ${isUp ? 'positive' : 'negative'}`;
    elements.priceChange.textContent = `${isUp ? '▲ +' : '▼ '}${money(indicators.change)} (${isUp ? '+' : ''}${indicators.changePercent}%)`;
  }

  if (elements.statLow) elements.statLow.textContent = money(indicators.low);
  if (elements.statHigh) elements.statHigh.textContent = money(indicators.high);
  if (elements.statVolatility) elements.statVolatility.textContent = `${indicators.volatility}%`;

  if (elements.statRsi) {
    const rsi = indicators.rsi;
    elements.statRsi.textContent = rsi && rsi.value !== null ? `${rsi.value} (${rsi.status})` : '—';
  }

  if (elements.statTrend && indicators.trend) {
    elements.statTrend.textContent = indicators.trend.label;
    const classMap = { bullish: 'trend-bullish', bearish: 'trend-bearish', neutral: 'trend-neutral' };
    elements.statTrend.className = `stat-pill-val ${classMap[indicators.trend.sentiment] || 'trend-neutral'}`;
  }
}

function updateHeaderAndTradeLink(assetId, name = null, symbol = null) {
  const ticker = marketTickers.find((item) => item.assetId === assetId);
  const resolvedName = name || ticker?.name || (assetId === 'SIM' ? 'Ativo Simulado' : assetId);
  const resolvedSymbol = symbol || ticker?.symbol || assetId;
  if (elements.chartAssetTitle) {
    elements.chartAssetTitle.textContent = `${resolvedName} (${resolvedSymbol})`;
  }
  if (elements.tradeBuyLink) {
    elements.tradeBuyLink.href = `/buy?assetId=${encodeURIComponent(assetId)}`;
  }
}

async function refreshMainChart() {
  if (refreshMainInProgress) return;
  refreshMainInProgress = true;
  try {
    const data = selectedAssetId === 'SIM'
      ? await request('/market/status')
      : await request(`/market/runtime/${encodeURIComponent(selectedAssetId)}`);

    runtimeCache.set(selectedAssetId, data);

    updateHeaderAndTradeLink(
      selectedAssetId,
      selectedAssetId === 'SIM' ? 'Ativo Simulado' : data.name,
      selectedAssetId === 'SIM' ? 'SIM' : data.symbol,
    );

    elements.price.textContent = Number.isFinite(data.currentPrice) ? money(data.currentPrice) : 'Sem cotação';
    elements.sequence.textContent = `Tick #${data.sequence ?? 0}`;
    elements.updatedAt.textContent = formatTime(data.updatedAt);
    elements.updatedAt.dateTime = data.updatedAt || '';

    renderServerIndicators(data.indicators);
    if (chartInstance) {
      chartInstance.setHistory(data.history || []);
    }

    setConnectionState(true, 'Mercado conectado');
  } catch (error) {
    setConnectionState(false, 'Sem conexão com o mercado');
    showFeedback(error.message, true);
  } finally {
    refreshMainInProgress = false;
  }
}

function getFilteredTickers() {
  const category = elements.categoryFilter?.value || '';
  const search = (elements.searchInput?.value || '').trim().toLowerCase();

  return marketTickers.filter((ticker) => {
    if (category && (ticker.categorySlug || 'stocks') !== category) return false;
    if (search) {
      const haystack = `${ticker.name} ${ticker.symbol}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

function renderSparklineCards() {
  if (!elements.sparklinesGrid) return;
  const filtered = getFilteredTickers();
  elements.sparklinesGrid.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-cell';
    empty.textContent = 'Nenhum ativo corresponde aos filtros.';
    elements.sparklinesGrid.append(empty);
    return;
  }

  for (const ticker of filtered) {
    const runtime = runtimeCache.get(ticker.assetId);
    const operationalStatus = ticker.operationalStatus || 'active';
    const currentPrice = runtime?.currentPrice ?? ticker.currentPrice;
    const changePercent = runtime?.indicators?.changePercent ?? null;
    const isPositive = changePercent === null ? true : changePercent >= 0;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `spark-card${ticker.assetId === selectedAssetId ? ' selected' : ''}`;
    card.addEventListener('click', () => selectAsset(ticker.assetId, { scroll: true }));

    const top = document.createElement('div');
    top.className = 'spark-card-top';
    const titleBox = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = ticker.name;
    const symbol = document.createElement('span');
    symbol.className = 'spark-card-symbol';
    symbol.textContent = ticker.symbol;
    titleBox.append(name, symbol);

    const status = document.createElement('span');
    status.className = `spark-card-status ${operationalStatus}`;
    status.textContent = operationalStatus === 'active'
      ? 'Ativo'
      : operationalStatus === 'paused'
        ? 'Pausado'
        : 'Indisponível';
    top.append(titleBox, status);

    const priceRow = document.createElement('div');
    priceRow.className = 'spark-card-price-row';
    const priceEl = document.createElement('strong');
    priceEl.className = 'spark-card-price';
    priceEl.textContent = operationalStatus === 'active' && Number.isFinite(currentPrice)
      ? money(currentPrice)
      : 'Sem cotação';
    const changeEl = document.createElement('span');
    changeEl.className = `spark-card-change ${isPositive ? 'positive' : 'negative'}`;
    changeEl.textContent = changePercent === null
      ? '—'
      : `${isPositive ? '+' : ''}${changePercent}%`;
    priceRow.append(priceEl, changeEl);

    const canvas = document.createElement('canvas');
    canvas.className = 'spark-canvas';
    canvas.width = 260;
    canvas.height = 48;

    const meta = document.createElement('div');
    meta.className = 'spark-card-meta';
    const categorySpan = document.createElement('span');
    categorySpan.textContent = ticker.categorySlug || 'stocks';
    const tickSpan = document.createElement('span');
    tickSpan.textContent = runtime ? `Tick #${runtime.sequence ?? 0}` : (ticker.dataSource || 'simulated');
    meta.append(categorySpan, tickSpan);

    card.append(top, priceRow, canvas, meta);
    elements.sparklinesGrid.append(card);

    const prices = Array.isArray(runtime?.history) ? runtime.history.map((point) => point.price) : [];
    if (prices.length >= 2) {
      renderSparkline(canvas, prices, isPositive);
    }
  }
}

async function refreshSparklines() {
  if (refreshSparklinesInProgress || !marketTickers.length) return;
  refreshSparklinesInProgress = true;
  try {
    const targets = getFilteredTickers().slice(0, 18);
    await Promise.allSettled(
      targets.map(async (ticker) => {
        const data = await request(`/market/runtime/${encodeURIComponent(ticker.assetId)}`);
        runtimeCache.set(ticker.assetId, data);
      }),
    );
    renderSparklineCards();
  } finally {
    refreshSparklinesInProgress = false;
  }
}

function selectAsset(assetId, { scroll = false } = {}) {
  selectedAssetId = assetId || 'SIM';
  if (elements.chartAssetSelect) {
    elements.chartAssetSelect.value = selectedAssetId;
  }
  updateHeaderAndTradeLink(selectedAssetId);
  renderSparklineCards();
  refreshMainChart();
  if (scroll && elements.mainChartPanel) {
    elements.mainChartPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function initializePage() {
  try {
    const [categories, tickers] = await Promise.all([
      request('/market/categories'),
      request('/market/tickers'),
    ]);

    if (elements.categoryFilter && Array.isArray(categories)) {
      for (const category of categories) {
        const option = document.createElement('option');
        option.value = category.slug;
        option.textContent = category.name;
        elements.categoryFilter.append(option);
      }
    }

    marketTickers = Array.isArray(tickers) ? tickers : [];

    if (elements.chartAssetSelect && marketTickers.length) {
      elements.chartAssetSelect.replaceChildren();
      for (const ticker of marketTickers) {
        const option = document.createElement('option');
        option.value = ticker.assetId;
        option.textContent = `${ticker.symbol} — ${ticker.name}`;
        elements.chartAssetSelect.append(option);
      }
      if (!marketTickers.some((ticker) => ticker.assetId === selectedAssetId)) {
        selectedAssetId = marketTickers[0].assetId || 'SIM';
      }
      elements.chartAssetSelect.value = selectedAssetId;
    }

    updateHeaderAndTradeLink(selectedAssetId);
    renderSparklineCards();
    await Promise.all([refreshMainChart(), refreshSparklines()]);
  } catch (error) {
    showFeedback(error.message, true);
  }
}

elements.chartAssetSelect?.addEventListener('change', () => {
  selectAsset(elements.chartAssetSelect.value);
});
elements.categoryFilter?.addEventListener('change', () => {
  renderSparklineCards();
  refreshSparklines();
});
elements.searchInput?.addEventListener('input', renderSparklineCards);

window.addEventListener('resize', () => {
  if (chartInstance) chartInstance.render();
});

setupToolbarEvents();
updateLegendVisibility();
initializePage();
window.setInterval(refreshMainChart, 3000);
window.setInterval(refreshSparklines, 6000);
