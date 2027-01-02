import { money, number, formatTime, request, showFeedback, setConnectionState, getApiKey } from '/src/js/common.js';
import { AdvancedMarketChart } from '/src/js/chartEngine.js';

const elements = {
  connectionDot: document.querySelector('#connection-dot'),
  connectionStatus: document.querySelector('#connection-status'),
  feedback: document.querySelector('#feedback'),
  chartAssetTitle: document.querySelector('#chart-asset-title'),
  chartAssetSelect: document.querySelector('#chart-asset-select'),
  pricePanel: document.querySelector('.price-panel'),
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
  volumeTotal: document.querySelector('#volume-total'),
  volumeBuys: document.querySelector('#volume-buys'),
  volumeSells: document.querySelector('#volume-sells'),
  pressureRatio: document.querySelector('#pressure-ratio'),
  pressureBuysBar: document.querySelector('#pressure-buys-bar'),
  pressureSellsBar: document.querySelector('#pressure-sells-bar'),
  nextEvent: document.querySelector('#next-event'),
  eventsCount: document.querySelector('#events-count'),
  eventsList: document.querySelector('#events-list'),
  trades: document.querySelector('#trades-body'),
};

let refreshInProgress = false;
let latestMarket = null;
let chartInstance = null;
let selectedAssetId = new URLSearchParams(window.location.search).get('assetId') || 'SIM';

// Inicializa motor de gráfico (apenas renderização visual, sem cálculo de indicadores)
if (elements.chartCanvas) {
  chartInstance = new AdvancedMarketChart(elements.chartCanvas, elements.chartTooltip);
}

// ── Toolbar Events ──────────────────────────────────────────────────────────────
function setupToolbarEvents() {
  document.querySelectorAll('#timeframe-buttons .btn-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#timeframe-buttons .btn-tool').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tf = btn.getAttribute('data-tf');
      if (chartInstance) chartInstance.setTimeframe(tf);
    });
  });

  document.querySelectorAll('#chart-type-buttons .btn-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chart-type-buttons .btn-tool').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const type = btn.getAttribute('data-type');
      if (chartInstance) chartInstance.setChartType(type);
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

// ── Renderizar indicadores vindos do servidor ───────────────────────────────────
function renderServerIndicators(indicators) {
  if (!indicators) return;

  // Variação de Preço
  if (elements.priceChange) {
    const isUp = indicators.change >= 0;
    elements.priceChange.className = `price-change-pill ${isUp ? 'positive' : 'negative'}`;
    elements.priceChange.textContent = `${isUp ? '▲ +' : '▼ '}${money(indicators.change)} (${isUp ? '+' : ''}${indicators.changePercent}%)`;
  }

  // KPIs
  if (elements.statLow) elements.statLow.textContent = money(indicators.low);
  if (elements.statHigh) elements.statHigh.textContent = money(indicators.high);
  if (elements.statVolatility) elements.statVolatility.textContent = `${indicators.volatility}%`;

  // RSI
  if (elements.statRsi) {
    const rsi = indicators.rsi;
    if (rsi && rsi.value !== null) {
      elements.statRsi.textContent = `${rsi.value} (${rsi.status})`;
    } else {
      elements.statRsi.textContent = '—';
    }
  }

  // Tendência
  if (elements.statTrend) {
    const trend = indicators.trend;
    if (trend) {
      elements.statTrend.textContent = trend.label;
      const classMap = { bullish: 'trend-bullish', bearish: 'trend-bearish', neutral: 'trend-neutral' };
      elements.statTrend.className = `stat-pill-val ${classMap[trend.sentiment] || 'trend-neutral'}`;
    }
  }

  // Pressão de Ordens
  if (indicators.orderPressure) {
    const op = indicators.orderPressure;
    if (elements.pressureRatio) elements.pressureRatio.textContent = op.ratioText;
    if (elements.pressureBuysBar) elements.pressureBuysBar.style.width = `${op.buyPercent}%`;
    if (elements.pressureSellsBar) elements.pressureSellsBar.style.width = `${op.sellPercent}%`;
  }
}

// ── Renderização ────────────────────────────────────────────────────────────────
function renderTrades(trades) {
  elements.trades.replaceChildren();
  if (!trades.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.className = 'empty-cell';
    cell.textContent = 'Ainda não há ordens neste mercado.';
    row.append(cell);
    elements.trades.append(row);
    return;
  }

  for (const trade of trades.slice(0, 10)) {
    const row = document.createElement('tr');
    const values = [
      { text: trade.side === 'BUY' ? 'Compra' : 'Venda', className: trade.side === 'BUY' ? 'side-buy' : 'side-sell' },
      { text: trade.username || '—' },
      { text: money(trade.price) },
      { text: number(trade.amount) },
      { text: money(trade.total) },
      { text: formatTime(trade.timestamp) },
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value.text;
      if (value.className) cell.className = value.className;
      row.append(cell);
    }
    elements.trades.append(row);
  }
}

function renderEvents(events = [], nextEventAt = null) {
  if (elements.nextEvent) {
    elements.nextEvent.textContent = formatTime(nextEventAt);
  }
  if (elements.eventsCount) {
    elements.eventsCount.textContent = `${events.length} evento${events.length === 1 ? '' : 's'}`;
  }

  if (!elements.eventsList) return;

  elements.eventsList.replaceChildren();

  if (!events.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-cell';
    empty.textContent = 'Nenhum evento decorrido até o momento.';
    elements.eventsList.append(empty);
    return;
  }

  for (const ev of events) {
    const item = document.createElement('article');
    item.className = 'event-item';

    const top = document.createElement('div');
    top.className = 'event-item-top';

    const badgeGroup = document.createElement('div');
    badgeGroup.className = 'event-badge-group';

    if (ev.category) {
      const category = document.createElement('span');
      category.className = 'event-category-badge';
      category.textContent = ev.category;
      badgeGroup.append(category);
    }

    if (Number.isFinite(ev.impactPercent)) {
      const impact = document.createElement('span');
      const isPos = ev.impactPercent >= 0;
      impact.className = `event-impact-badge ${isPos ? 'event-impact-positive' : 'event-impact-negative'}`;
      impact.textContent = `${isPos ? '+' : ''}${ev.impactPercent.toFixed(2)}%`;
      badgeGroup.append(impact);
    }

    top.append(badgeGroup);

    if (ev.occurredAt) {
      const time = document.createElement('time');
      time.className = 'event-time';
      time.dateTime = ev.occurredAt;
      time.textContent = formatTime(ev.occurredAt);
      top.append(time);
    }

    const title = document.createElement('h3');
    title.textContent = ev.title || 'Evento de mercado';

    const desc = document.createElement('p');
    desc.textContent = ev.description || '';

    item.append(top, title, desc);
    elements.eventsList.append(item);
  }
}

function updateChartHeader(assetId, name = null, symbol = null) {
  if (!elements.chartAssetTitle) return;
  const ticker = marketTickers.find((item) => item.assetId === assetId);
  const resolvedName = name || ticker?.name || (assetId === 'SIM' ? 'Ativo simulado' : assetId);
  const resolvedSymbol = symbol || ticker?.symbol || assetId;
  elements.chartAssetTitle.textContent = `${resolvedName} (${resolvedSymbol})`;
}

function renderMarket(market, runtime = null) {
  latestMarket = market;
  const isSim = selectedAssetId === 'SIM' || !runtime;
  const priceSource = isSim ? market : runtime;

  updateChartHeader(
    selectedAssetId,
    isSim ? 'Ativo simulado' : runtime?.name,
    isSim ? 'SIM' : runtime?.symbol,
  );

  elements.price.textContent = Number.isFinite(priceSource.currentPrice)
    ? money(priceSource.currentPrice)
    : 'Sem cotação';
  elements.sequence.textContent = `Tick #${priceSource.sequence ?? 0}`;
  elements.updatedAt.textContent = formatTime(priceSource.updatedAt);
  elements.updatedAt.dateTime = priceSource.updatedAt || '';

  elements.volumeTotal.textContent = isSim ? money(market.volume.total) : '—';
  elements.volumeBuys.textContent = isSim ? money(market.volume.buys) : '—';
  elements.volumeSells.textContent = isSim ? money(market.volume.sells) : '—';

  // Indicadores pré-processados no servidor
  renderServerIndicators(priceSource.indicators);

  const events = Array.isArray(market.events)
    ? market.events
    : (market.latestEvent ? [market.latestEvent] : []);
  renderEvents(events, market.nextEventAt);

  // Atualiza gráfico visual (o canvas usa os dados crus para renderização interativa)
  if (chartInstance) {
    chartInstance.setHistory(priceSource.history || []);
  }

  const trades = Array.isArray(market.recentTrades)
    ? market.recentTrades.filter((trade) =>
        isSim ? (!trade.assetId || trade.assetId === 'SIM') : trade.assetId === selectedAssetId,
      )
    : [];
  renderTrades(trades);
}

async function refreshMarket() {
  if (refreshInProgress) return;
  refreshInProgress = true;
  try {
    if (selectedAssetId === 'SIM') {
      const market = await request('/market/status');
      renderMarket(market);
    } else {
      const [runtime, market] = await Promise.all([
        request(`/market/runtime/${encodeURIComponent(selectedAssetId)}`),
        request('/market/status'),
      ]);
      renderMarket(market, runtime);
    }
    setConnectionState(true, 'Mercado conectado');
  } catch (error) {
    setConnectionState(false, 'Sem conexão com o mercado');
    showFeedback(error.message, true);
  } finally {
    refreshInProgress = false;
  }
}

function selectChartAsset(assetId, { scroll = false } = {}) {
  selectedAssetId = assetId || 'SIM';
  if (elements.chartAssetSelect) {
    elements.chartAssetSelect.value = selectedAssetId;
  }
  updateChartHeader(selectedAssetId);
  renderMarketCards();
  refreshMarket();
  if (scroll && elements.pricePanel) {
    elements.pricePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

window.addEventListener('resize', () => {
  if (chartInstance) {
    chartInstance.render();
  }
});

setupToolbarEvents();
updateLegendVisibility();
refreshMarket();
window.setInterval(refreshMarket, 3000);

let marketTickers = [];
let watchedAssetIds = new Set(['SIM']);
let favoriteAssetIds = new Set(['SIM']);

async function loadWatchlist() {
  if (!getApiKey()) return;
  try {
    const watchlist = await request('/account/watchlist');
    watchedAssetIds = new Set(watchlist.watchedAssetIds || ['SIM']);
    favoriteAssetIds = new Set(watchlist.favoriteAssetIds || ['SIM']);
  } catch {
    watchedAssetIds = new Set(['SIM']);
  }
}

async function saveWatchlist() {
  if (!getApiKey()) {
    showFeedback('Entre em uma carteira para salvar ativos acompanhados.', true);
    return;
  }
  try {
    await request('/account/watchlist', {
      method: 'PUT',
      body: JSON.stringify({
        watchedAssetIds: [...watchedAssetIds],
        favoriteAssetIds: [...favoriteAssetIds],
      }),
    });
  } catch (error) {
    showFeedback(error.message, true);
  }
}

function renderMarketCards() {
  const container = document.querySelector('#market-cards');
  const category = document.querySelector('#market-category-filter')?.value || '';
  const search = (document.querySelector('#market-search')?.value || '').trim().toLowerCase();

  const filtered = marketTickers.filter((ticker) => {
    if (category && (ticker.categorySlug || 'stocks') !== category) return false;
    if (search) {
      const haystack = `${ticker.name} ${ticker.symbol}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  container.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-cell';
    empty.textContent = 'Nenhum ticker corresponde aos filtros.';
    container.append(empty);
    return;
  }

  for (const ticker of filtered) {
    const card = document.createElement('article');
    card.className = `market-card${ticker.assetId === selectedAssetId ? ' selected' : ''}`;

    const top = document.createElement('div');
    top.className = 'market-card-top';
    const title = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = ticker.name;
    const symbol = document.createElement('span');
    symbol.className = 'market-card-symbol';
    symbol.textContent = ticker.symbol;
    title.append(name, symbol);
    const status = document.createElement('span');
    const operationalStatus = ticker.operationalStatus || 'active';
    status.className = `market-status ${operationalStatus}`;
    status.textContent = operationalStatus === 'active'
      ? 'Ativo'
      : operationalStatus === 'paused'
        ? 'Pausado'
        : 'Indisponível';
    top.append(title, status);

    const price = document.createElement('strong');
    price.className = 'market-card-price';
    price.textContent = operationalStatus === 'active'
      ? money(ticker.currentPrice)
      : 'Sem cotação';

    const meta = document.createElement('div');
    meta.className = 'market-card-meta';
    const categoryName = document.createElement('span');
    categoryName.textContent = ticker.categorySlug || 'stocks';
    const source = document.createElement('span');
    source.textContent = ticker.dataSource || 'simulated';
    meta.append(categoryName, source);

    const actions = document.createElement('div');
    actions.className = 'market-card-actions';
    const viewChart = document.createElement('button');
    viewChart.type = 'button';
    viewChart.textContent = 'Gráfico';
    viewChart.addEventListener('click', () => {
      selectChartAsset(ticker.assetId, { scroll: true });
    });
    const details = document.createElement('button');
    details.type = 'button';
    details.textContent = 'Detalhes';
    details.addEventListener('click', () => {
      window.location.href = `/wallet?assetId=${encodeURIComponent(ticker.assetId)}`;
    });
    const watch = document.createElement('button');
    watch.type = 'button';
    watch.textContent = watchedAssetIds.has(ticker.assetId) ? 'Remover' : 'Acompanhar';
    watch.addEventListener('click', () => {
      if (watchedAssetIds.has(ticker.assetId)) {
        watchedAssetIds.delete(ticker.assetId);
        favoriteAssetIds.delete(ticker.assetId);
      } else {
        watchedAssetIds.add(ticker.assetId);
      }
      saveWatchlist().then(renderMarketCards);
    });
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = favoriteAssetIds.has(ticker.assetId) ? 'favorite' : '';
    favorite.textContent = favoriteAssetIds.has(ticker.assetId) ? 'Favorito' : 'Favoritar';
    favorite.addEventListener('click', () => {
      if (favoriteAssetIds.has(ticker.assetId)) {
        favoriteAssetIds.delete(ticker.assetId);
      } else {
        favoriteAssetIds.add(ticker.assetId);
        watchedAssetIds.add(ticker.assetId);
      }
      saveWatchlist().then(renderMarketCards);
    });
    actions.append(viewChart, details, watch, favorite);
    card.append(top, price, meta, actions);
    container.append(card);
  }
}

async function loadMarkets() {
  try {
    const [categories, tickers] = await Promise.all([
      request('/market/categories'),
      request('/market/tickers'),
    ]);
    const categorySelect = document.querySelector('#market-category-filter');
    for (const category of categories) {
      const option = document.createElement('option');
      option.value = category.slug;
      option.textContent = category.name;
      categorySelect.append(option);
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
        selectedAssetId = 'SIM';
      }
      elements.chartAssetSelect.value = selectedAssetId;
      updateChartHeader(selectedAssetId);
    }
    await loadWatchlist();
    renderMarketCards();
  } catch (error) {
    showFeedback(error.message, true);
  }
}

async function loadPortfolioSummary() {
  if (!getApiKey()) return;
  try {
    const summary = await request('/account/portfolio/summary');
    const panel = document.querySelector('#portfolio-summary');
    panel.hidden = false;
    document.querySelector('#summary-cash').textContent = money(summary.balance);
    document.querySelector('#summary-allocated').textContent = money(summary.allocatedCapital);
    document.querySelector('#summary-equity').textContent = money(summary.totalEquity);
    document.querySelector('#summary-realized').textContent = money(summary.realizedProfit);
    document.querySelector('#summary-unrealized').textContent = money(summary.unrealizedProfit);
    document.querySelector('#summary-open').textContent = String(summary.openPositionCount);
  } catch {
    document.querySelector('#portfolio-summary').hidden = true;
  }
}

document.querySelector('#market-category-filter')?.addEventListener('change', renderMarketCards);
document.querySelector('#market-search')?.addEventListener('input', renderMarketCards);
elements.chartAssetSelect?.addEventListener('change', () => {
  selectChartAsset(elements.chartAssetSelect.value);
});
loadMarkets();
loadPortfolioSummary();
