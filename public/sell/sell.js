import {
  money,
  number,
  request,
  showFeedback,
  setConnectionState,
  clearApiKey,
  getApiKey,
  updateAuthNavigation,
} from '/src/js/common.js';
import {
  createClientOrderId,
  getAssetPositions,
  getAssetQuantity,
  loadSelectableTickers,
  loadMarketQuote,
  syncWalletSubnavLinks,
} from '/src/js/walletHelpers.js';

const elements = {
  guestState: document.querySelector('#sell-guest-state'),
  authState: document.querySelector('#sell-auth-state'),
  tradeCurrentPrice: document.querySelector('#trade-current-price'),
  tradeAssetSelect: document.querySelector('#trade-asset-select'),
  tradePriceDelta: document.querySelector('#trade-price-delta'),
  walletSparkline: document.querySelector('#wallet-sparkline'),
  formSell: document.querySelector('#form-sell'),
  sellAmount: document.querySelector('#sell-amount'),
  sellAvailableAssets: document.querySelector('#sell-available-assets'),
  sellPreviewPrice: document.querySelector('#sell-preview-price'),
  sellPreviewUsd: document.querySelector('#sell-preview-usd'),
  btnSubmitSell: document.querySelector('#btn-submit-sell'),
  sellLotSelect: document.querySelector('#sell-lot-select'),
  sellLotAlert: document.querySelector('#sell-lot-alert'),
  sellLotAlertTitle: document.querySelector('#sell-lot-alert-title'),
  sellLotAlertBadge: document.querySelector('#sell-lot-alert-badge'),
  sellLotAlertBody: document.querySelector('#sell-lot-alert-body'),
};

let currentAccount = null;
let currentPrice = 0;
let selectedAssetId = 'SIM';
let currentAssetPositions = [];
let pendingPositionId = new URLSearchParams(window.location.search).get('positionId') || '';
let hasAppliedInitialQuery = false;
let refreshInProgress = false;

function renderGuestState() {
  elements.guestState.hidden = false;
  elements.authState.hidden = true;
  setConnectionState(false, 'Nenhuma carteira conectada');
}

function renderAuthState() {
  elements.guestState.hidden = true;
  elements.authState.hidden = false;
}

function computeLotMetrics(pos) {
  const unitPrice = currentPrice > 0 ? currentPrice : pos.buyPrice;
  const cost = pos.quantity * pos.buyPrice;
  const currentValue = pos.quantity * unitPrice;
  const profit = currentPrice > 0 ? currentValue - cost : (pos.profit || 0);
  const profitPercent = Number.isFinite(pos.profitPercent)
    ? pos.profitPercent
    : (cost > 0 ? Number(((profit / cost) * 100).toFixed(2)) : 0);
  return { profit, profitPercent };
}

function updateSellPreview() {
  const qty = Number(elements.sellAmount.value) || 0;
  elements.sellPreviewPrice.textContent = currentPrice > 0 ? money(currentPrice) : '—';
  if (qty > 0 && currentPrice > 0) {
    const estUsd = qty * currentPrice;
    elements.sellPreviewUsd.textContent = `~ ${money(estUsd)} USD`;
  } else {
    elements.sellPreviewUsd.textContent = '$ 0,00 USD';
  }
}

function handleLotSelectChange({ overwriteAmount = false } = {}) {
  if (!elements.sellLotSelect) return;
  const posId = elements.sellLotSelect.value;
  const selected = currentAssetPositions.find((p) => p.positionId === posId);

  if (!selected) {
    if (elements.sellLotAlert) elements.sellLotAlert.hidden = true;
    updateSellPreview();
    return;
  }

  const { profit, profitPercent } = computeLotMetrics(selected);
  if (elements.sellLotAlert) {
    elements.sellLotAlert.hidden = false;
    const isProfit = profit >= 0;
    elements.sellLotAlert.className = `sell-lot-alert ${isProfit ? 'profit' : 'loss'}`;
    if (elements.sellLotAlertTitle) {
      elements.sellLotAlertTitle.textContent = `Lote #${selected.positionId.slice(-6)} Selecionado`;
    }
    if (elements.sellLotAlertBadge) {
      elements.sellLotAlertBadge.textContent = isProfit
        ? `LUCRO: +${money(profit)} (+${profitPercent}%)`
        : `PREJUÍZO: ${money(profit)} (${profitPercent}%)`;
      elements.sellLotAlertBadge.className = `profit-badge ${isProfit ? 'positive' : 'negative'}`;
    }
    if (elements.sellLotAlertBody) {
      elements.sellLotAlertBody.textContent = `Comprado a ${money(selected.buyPrice)} · Saldo do lote: ${number(selected.quantity)} ativos · Cotação vigente: ${money(currentPrice)}.`;
    }
  }

  if (overwriteAmount) {
    elements.sellAmount.value = selected.quantity.toFixed(6);
  }
  updateSellPreview();
}

function renderLotSelect(positions) {
  if (!elements.sellLotSelect) return;
  const desiredSelection = pendingPositionId || elements.sellLotSelect.value;
  const hasPending = Boolean(pendingPositionId);
  pendingPositionId = '';

  elements.sellLotSelect.replaceChildren();

  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = 'Todos os lotes / Padrão (FIFO)';
  elements.sellLotSelect.append(defaultOpt);

  const list = Array.isArray(positions) ? positions : [];
  for (const pos of list) {
    const opt = document.createElement('option');
    opt.value = pos.positionId;
    const { profit } = computeLotMetrics(pos);
    const isUp = profit >= 0;
    opt.textContent = `Lote #${pos.positionId.slice(-6)} · ${number(pos.quantity)} un. @ ${money(pos.buyPrice)} (${isUp ? '+' : ''}${money(profit)})`;
    elements.sellLotSelect.append(opt);
  }

  if (list.some((p) => p.positionId === desiredSelection)) {
    elements.sellLotSelect.value = desiredSelection;
    handleLotSelectChange({ overwriteAmount: hasPending });
  } else {
    elements.sellLotSelect.value = '';
    handleLotSelectChange();
  }
}

function renderAccount(account) {
  currentAccount = account;
  if (!account) {
    renderGuestState();
    return;
  }

  renderAuthState();
  currentAssetPositions = getAssetPositions(account, selectedAssetId);
  const selectedQuantity = getAssetQuantity(account, selectedAssetId);
  elements.sellAvailableAssets.textContent = `${number(selectedQuantity)} ativos`;
  renderLotSelect(currentAssetPositions);
  updateSellPreview();
}

elements.sellAmount.addEventListener('input', updateSellPreview);
elements.sellLotSelect.addEventListener('change', () => handleLotSelectChange({ overwriteAmount: true }));

document.querySelectorAll('[data-sell-pct]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!currentAccount) return;
    const pct = Number(btn.dataset.sellPct) || 0;
    const selectedLotId = elements.sellLotSelect?.value;
    const selectedLot = selectedLotId
      ? currentAssetPositions.find((p) => p.positionId === selectedLotId)
      : null;
    const available = selectedLot
      ? selectedLot.quantity
      : getAssetQuantity(currentAccount, selectedAssetId);
    const amount = available * pct;
    elements.sellAmount.value = amount > 0 ? amount.toFixed(6) : '';
    updateSellPreview();
  });
});

async function refreshMarketPrice() {
  try {
    const price = await loadMarketQuote(selectedAssetId, {
      priceEl: elements.tradeCurrentPrice,
      deltaEl: elements.tradePriceDelta,
      sparklineEl: elements.walletSparkline,
    });
    if (price) {
      currentPrice = price;
      updateSellPreview();
      if (currentAccount) renderLotSelect(currentAssetPositions);
    }
  } catch {
    // Falha silenciosa no refresh contínuo de cotação
  }
}

elements.tradeAssetSelect.addEventListener('change', () => {
  selectedAssetId = elements.tradeAssetSelect.value || 'SIM';
  syncWalletSubnavLinks(selectedAssetId);
  if (currentAccount) renderAccount(currentAccount);
  refreshMarketPrice();
});

async function refreshAll() {
  if (refreshInProgress) return;
  const key = getApiKey();
  if (!key) {
    renderGuestState();
    return;
  }

  refreshInProgress = true;
  try {
    const data = await request('/account');

    const { assetId } = await loadSelectableTickers(
      elements.tradeAssetSelect,
      selectedAssetId,
      { applyQueryParam: !hasAppliedInitialQuery },
    );
    hasAppliedInitialQuery = true;
    selectedAssetId = assetId;
    syncWalletSubnavLinks(selectedAssetId);

    renderAccount(data.account);
    await refreshMarketPrice();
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

elements.formSell.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = Number(elements.sellAmount.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    showFeedback('Informe uma quantidade de venda válida maior que zero.', true);
    return;
  }

  const positionId = elements.sellLotSelect?.value || undefined;
  const payload = {
    amount,
    assetId: selectedAssetId,
    clientOrderId: createClientOrderId(),
    ...(positionId ? { positionId } : {}),
  };

  elements.btnSubmitSell.disabled = true;
  try {
    const data = await request('/orders/sell', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    elements.sellAmount.value = '';
    if (elements.sellLotSelect) elements.sellLotSelect.value = '';
    renderAccount(data.account);

    const profitMsg = data.order?.realizedProfit !== undefined
      ? ` (Resultado da operação: ${data.order.realizedProfit >= 0 ? '+' : ''}${money(data.order.realizedProfit)})`
      : '';
    showFeedback(`Venda concluída com sucesso! ${number(data.order.amount)} ativo(s) por ${money(data.order.total)}.${profitMsg}`);
  } catch (error) {
    showFeedback(error.message, true);
  } finally {
    elements.btnSubmitSell.disabled = false;
  }
});

refreshAll();
window.setInterval(refreshAll, 3000);
