import {
  money,
  number,
  formatTime,
  request,
  showFeedback,
  setConnectionState,
  clearApiKey,
  getApiKey,
  updateAuthNavigation,
} from '/src/js/common.js';
import { syncWalletSubnavLinks } from '/src/js/walletHelpers.js';

const elements = {
  guestState: document.querySelector('#wallet-guest-state'),
  authState: document.querySelector('#wallet-auth-state'),
  username: document.querySelector('#account-username'),
  btnCopyKey: document.querySelector('#btn-copy-key'),
  btnDisconnect: document.querySelector('#btn-disconnect'),
  accountCash: document.querySelector('#account-cash'),
  accountAssets: document.querySelector('#account-assets'),
  accountEstimatedValue: document.querySelector('#account-estimated-value'),
  accountTotalEquity: document.querySelector('#account-total-equity'),
  accountRealizedProfit: document.querySelector('#account-realized-profit'),
  accountUnrealizedProfit: document.querySelector('#account-unrealized-profit'),
  allocCashPct: document.querySelector('#alloc-cash-pct'),
  allocAssetsPct: document.querySelector('#alloc-assets-pct'),
  allocCashBar: document.querySelector('#alloc-cash-bar'),
  allocAssetsBar: document.querySelector('#alloc-assets-bar'),
  positionsAssetFilter: document.querySelector('#positions-asset-filter'),
  positionsCount: document.querySelector('#positions-count'),
  positionsPrev: document.querySelector('#positions-prev'),
  positionsNext: document.querySelector('#positions-next'),
  positionsPage: document.querySelector('#positions-page'),
  positionsList: document.querySelector('#positions-list'),
  accountHistory: document.querySelector('#account-history'),
  filterAll: document.querySelector('#filter-all'),
  filterBuy: document.querySelector('#filter-buy'),
  filterSell: document.querySelector('#filter-sell'),
  countAll: document.querySelector('#count-all'),
  countBuy: document.querySelector('#count-buy'),
  countSell: document.querySelector('#count-sell'),
};

let currentAccount = null;
let portfolioSummary = null;
let tickerList = [];
let selectedAssetFilter = new URLSearchParams(window.location.search).get('assetId') || '';
let positionsOffset = 0;
const positionsPageSize = 100;
let rawHistory = [];
let activeHistoryFilter = 'ALL';
let refreshInProgress = false;

syncWalletSubnavLinks(selectedAssetFilter || 'SIM');

function renderGuestState() {
  elements.guestState.hidden = false;
  elements.authState.hidden = true;
  setConnectionState(false, 'Nenhuma carteira conectada');
}

function renderAuthState() {
  elements.guestState.hidden = true;
  elements.authState.hidden = false;
}

function collectCustodyLots(account) {
  if (!account) return [];
  const priceByAsset = new Map();
  if (account.currentPrice) priceByAsset.set('SIM', account.currentPrice);
  for (const entry of portfolioSummary?.byTicker || []) {
    if (entry.currentPrice) priceByAsset.set(entry.assetId, entry.currentPrice);
  }

  const symbolByAsset = new Map([['SIM', 'SIM']]);
  for (const ticker of tickerList) {
    symbolByAsset.set(ticker.assetId, ticker.symbol || ticker.assetId);
  }

  const lots = [];
  for (const pos of account.positions || []) {
    const unitPrice = priceByAsset.get('SIM') || (pos.quantity > 0 ? pos.currentValue / pos.quantity : pos.buyPrice);
    lots.push({
      ...pos,
      assetId: 'SIM',
      symbol: symbolByAsset.get('SIM') || 'SIM',
      unitPrice,
    });
  }

  for (const [assetId, group] of Object.entries(account.positionsByAsset || {})) {
    if (assetId === 'SIM') continue;
    for (const lot of group?.positions || []) {
      const unitPrice = priceByAsset.get(assetId) || lot.buyPrice;
      const cost = lot.quantity * lot.buyPrice;
      const currentValue = lot.quantity * unitPrice;
      const profit = currentValue - cost;
      const profitPercent = cost > 0 ? Number(((profit / cost) * 100).toFixed(2)) : 0;
      lots.push({
        ...lot,
        assetId,
        symbol: symbolByAsset.get(assetId) || assetId,
        unitPrice,
        currentValue,
        profit,
        profitPercent,
      });
    }
  }

  return lots;
}

function renderAssetFilterOptions(lots) {
  if (!elements.positionsAssetFilter) return;
  const assetIds = new Set(lots.map((lot) => lot.assetId));
  for (const ticker of tickerList) assetIds.add(ticker.assetId);

  const symbolByAsset = new Map([['SIM', 'SIM']]);
  for (const ticker of tickerList) {
    symbolByAsset.set(ticker.assetId, `${ticker.symbol} - ${ticker.name}`);
  }

  elements.positionsAssetFilter.replaceChildren();
  const allOption = document.createElement('option');
  allOption.value = '';
  allOption.textContent = 'Todos os ativos';
  elements.positionsAssetFilter.append(allOption);

  for (const assetId of assetIds) {
    const option = document.createElement('option');
    option.value = assetId;
    option.textContent = symbolByAsset.get(assetId) || assetId;
    elements.positionsAssetFilter.append(option);
  }

  if (selectedAssetFilter && assetIds.has(selectedAssetFilter)) {
    elements.positionsAssetFilter.value = selectedAssetFilter;
  } else {
    selectedAssetFilter = '';
    elements.positionsAssetFilter.value = '';
  }
}

function renderPositions(account) {
  if (!elements.positionsList) return;
  const allLots = collectCustodyLots(account);
  renderAssetFilterOptions(allLots);

  const filteredLots = selectedAssetFilter
    ? allLots.filter((lot) => lot.assetId === selectedAssetFilter)
    : allLots;
  const pagination = account.positionsPagination || {
    offset: positionsOffset,
    limit: positionsPageSize,
    total: filteredLots.length,
    hasMore: false,
  };
  positionsOffset = pagination.offset;

  if (elements.positionsCount) elements.positionsCount.textContent = pagination.total;
  if (elements.positionsPage) {
    const first = filteredLots.length === 0 ? 0 : pagination.offset + 1;
    const last = Math.min(pagination.offset + filteredLots.length, pagination.total);
    elements.positionsPage.textContent = `${first}-${last} de ${pagination.total}`;
  }
  if (elements.positionsPrev) elements.positionsPrev.disabled = pagination.offset === 0;
  if (elements.positionsNext) elements.positionsNext.disabled = !pagination.hasMore;
  elements.positionsList.replaceChildren();

  if (!filteredLots.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 8;
    cell.className = 'empty-cell';
    cell.textContent = pagination.total === 0 && !selectedAssetFilter
      ? 'Nenhum lote de ativo em custódia. Suas compras aparecerão aqui separadas por preço.'
      : pagination.total === 0
        ? 'Nenhum lote encontrado para o ativo selecionado.'
        : 'Nenhum lote nesta pagina.';
    row.append(cell);
    elements.positionsList.append(row);
    return;
  }

  for (const pos of filteredLots) {
    const row = document.createElement('tr');

    const tdAsset = document.createElement('td');
    const assetPill = document.createElement('span');
    assetPill.className = 'asset-pill';
    assetPill.textContent = pos.symbol;
    tdAsset.append(assetPill);

    const tdTime = document.createElement('td');
    tdTime.textContent = formatTime(pos.createdAt);

    const tdBuyPrice = document.createElement('td');
    tdBuyPrice.textContent = money(pos.buyPrice);

    const tdCurrentPrice = document.createElement('td');
    tdCurrentPrice.textContent = money(pos.unitPrice);

    const tdQty = document.createElement('td');
    tdQty.textContent = number(pos.quantity);

    const tdVal = document.createElement('td');
    tdVal.textContent = money(pos.currentValue);

    const tdProfit = document.createElement('td');
    const badge = document.createElement('span');
    const isProfit = pos.profit > 0;
    const isLoss = pos.profit < 0;
    badge.className = `profit-badge ${isProfit ? 'positive' : isLoss ? 'negative' : 'neutral'}`;
    const sign = isProfit ? '+ ' : isLoss ? '- ' : '';
    const pctSign = isProfit ? '+' : '';
    const pctValue = Number.isFinite(pos.profitPercent) ? pos.profitPercent : 0;
    badge.textContent = `${sign}${money(Math.abs(pos.profit))} (${pctSign}${pctValue}%)`;
    tdProfit.append(badge);

    const tdAction = document.createElement('td');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-sell-lot';
    btn.textContent = 'Vender este lote';
    btn.title = `Ir para venda do lote de ${number(pos.quantity)} ${pos.symbol} comprados a ${money(pos.buyPrice)}`;
    btn.addEventListener('click', () => {
      const params = new URLSearchParams({
        assetId: pos.assetId,
        positionId: pos.positionId,
      });
      window.location.href = `/sell?${params.toString()}`;
    });
    tdAction.append(btn);

    row.append(tdAsset, tdTime, tdBuyPrice, tdCurrentPrice, tdQty, tdVal, tdProfit, tdAction);
    elements.positionsList.append(row);
  }
}

function renderAccount(account) {
  currentAccount = account;
  if (!account) {
    renderGuestState();
    return;
  }

  renderAuthState();
  elements.username.textContent = account.username || 'trader';
  elements.accountAssets.textContent = number(account.assetBalance);
  renderPositions(account);
}

function renderHistoryRows() {
  const filtered = rawHistory.filter((item) => {
    if (activeHistoryFilter === 'ALL') return true;
    return item.type === activeHistoryFilter;
  });

  elements.accountHistory.replaceChildren();

  if (!filtered.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.className = 'empty-cell';
    cell.textContent = rawHistory.length === 0
      ? 'Nenhuma operação realizada nesta carteira ainda.'
      : 'Nenhuma movimentação corresponde ao filtro selecionado.';
    row.append(cell);
    elements.accountHistory.append(row);
    return;
  }

  for (const item of filtered.slice(0, 30)) {
    const row = document.createElement('tr');
    const isBuy = item.type === 'BUY';

    const tdType = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = isBuy ? 'badge-buy' : 'badge-sell';
    badge.textContent = isBuy ? 'COMPRA' : 'VENDA';
    tdType.append(badge);

    const tdAsset = document.createElement('td');
    const assetPill = document.createElement('span');
    assetPill.className = 'asset-pill';
    assetPill.textContent = item.assetId || 'SIM';
    tdAsset.append(assetPill);

    const tdPrice = document.createElement('td');
    tdPrice.textContent = money(item.price);

    const tdAmount = document.createElement('td');
    tdAmount.textContent = number(item.amount);

    const tdTotal = document.createElement('td');
    tdTotal.textContent = money(item.total);
    tdTotal.className = isBuy ? 'side-buy' : 'side-sell';

    const tdTime = document.createElement('td');
    tdTime.textContent = formatTime(item.timestamp);

    row.append(tdType, tdAsset, tdPrice, tdAmount, tdTotal, tdTime);
    elements.accountHistory.append(row);
  }
}

function updateHistoryCounters() {
  const buys = rawHistory.filter((i) => i.type === 'BUY').length;
  const sells = rawHistory.filter((i) => i.type === 'SELL').length;
  elements.countAll.textContent = rawHistory.length;
  elements.countBuy.textContent = buys;
  elements.countSell.textContent = sells;
}

function setHistoryFilter(filter) {
  activeHistoryFilter = filter;
  elements.filterAll.classList.toggle('active', filter === 'ALL');
  elements.filterBuy.classList.toggle('active', filter === 'BUY');
  elements.filterSell.classList.toggle('active', filter === 'SELL');
  renderHistoryRows();
}

elements.filterAll.addEventListener('click', () => setHistoryFilter('ALL'));
elements.filterBuy.addEventListener('click', () => setHistoryFilter('BUY'));
elements.filterSell.addEventListener('click', () => setHistoryFilter('SELL'));

if (elements.positionsAssetFilter) {
  elements.positionsAssetFilter.addEventListener('change', () => {
    selectedAssetFilter = elements.positionsAssetFilter.value || '';
    positionsOffset = 0;
    syncWalletSubnavLinks(selectedAssetFilter || 'SIM');
    refreshAll();
  });
}

elements.positionsPrev?.addEventListener('click', () => {
  positionsOffset = Math.max(0, positionsOffset - positionsPageSize);
  refreshAll();
});

elements.positionsNext?.addEventListener('click', () => {
  positionsOffset += positionsPageSize;
  refreshAll();
});

async function loadHistory() {
  try {
    const history = await request('/account/history');
    rawHistory = Array.isArray(history) ? history : [];
    updateHistoryCounters();
    renderHistoryRows();
  } catch {
    // Falha silenciosa no refresh contínuo
  }
}

async function loadTickers() {
  try {
    const tickers = await request('/market/tickers');
    tickerList = Array.isArray(tickers) ? tickers : [];
  } catch {
    // Mantém lista anterior em caso de erro temporário
  }
}

async function loadPortfolioSummary() {
  try {
    const summary = await request('/account/portfolio/summary');
    portfolioSummary = summary;
    if (elements.accountCash) elements.accountCash.textContent = money(summary.balance);
    if (elements.accountEstimatedValue) elements.accountEstimatedValue.textContent = money(summary.allocatedCapital);
    if (elements.accountTotalEquity) elements.accountTotalEquity.textContent = money(summary.totalEquity);
    if (elements.accountRealizedProfit) {
      elements.accountRealizedProfit.textContent = money(summary.realizedProfit);
    }
    if (elements.accountUnrealizedProfit) {
      elements.accountUnrealizedProfit.textContent = money(summary.unrealizedProfit);
    }

    const balance = Number(summary.balance) || 0;
    const allocatedCapital = Number(summary.allocatedCapital) || 0;
    const totalEquity = Number(summary.totalEquity) || 0;
    const cashPercent = totalEquity > 0
      ? Math.round((balance / totalEquity) * 100)
      : 100;
    const assetsPercent = 100 - cashPercent;
    if (elements.allocCashPct) {
      elements.allocCashPct.textContent = `${cashPercent}% (${money(balance)})`;
    }
    if (elements.allocAssetsPct) {
      elements.allocAssetsPct.textContent = `${assetsPercent}% (${money(allocatedCapital)})`;
    }
    if (elements.allocCashBar) elements.allocCashBar.style.width = `${cashPercent}%`;
    if (elements.allocAssetsBar) elements.allocAssetsBar.style.width = `${assetsPercent}%`;
  } catch {
    if (elements.accountRealizedProfit) elements.accountRealizedProfit.textContent = '—';
    if (elements.accountUnrealizedProfit) elements.accountUnrealizedProfit.textContent = '—';
  }
}

async function refreshAll() {
  if (refreshInProgress) return;
  const key = getApiKey();
  if (!key) {
    renderGuestState();
    return;
  }

  refreshInProgress = true;
  try {
    const accountQuery = new URLSearchParams({
      positionsLimit: String(positionsPageSize),
      positionsOffset: String(positionsOffset),
    });
    if (selectedAssetFilter) accountQuery.set('assetId', selectedAssetFilter);
    const [accountData] = await Promise.all([
      request(`/account?${accountQuery.toString()}`),
      loadTickers(),
      loadHistory(),
      loadPortfolioSummary(),
    ]);
    renderAccount(accountData.account);
    setConnectionState(true, 'Carteira conectada');
  } catch (error) {
    clearApiKey();
    renderGuestState();
    updateAuthNavigation();
    showFeedback(`${error.message || 'Sessão expirada.'} Por favor, reconecte-se.`, true);
  } finally {
    refreshInProgress = false;
  }
}

elements.btnCopyKey.addEventListener('click', async () => {
  const key = getApiKey();
  if (!key) {
    showFeedback('Nenhuma chave ativa para copiar.', true);
    return;
  }
  try {
    await navigator.clipboard.writeText(key);
    showFeedback('Chave de API copiada para a área de transferência.');
  } catch {
    showFeedback('Não foi possível copiar automaticamente.', true);
  }
});

elements.btnDisconnect.addEventListener('click', () => {
  clearApiKey();
  renderGuestState();
  updateAuthNavigation();
  showFeedback('Carteira desconectada com sucesso.');
});

refreshAll();
window.setInterval(refreshAll, 3000);
