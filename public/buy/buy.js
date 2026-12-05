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
  loadSelectableTickers,
  loadMarketQuote,
  syncWalletSubnavLinks,
} from '/src/js/walletHelpers.js';

const elements = {
  guestState: document.querySelector('#buy-guest-state'),
  authState: document.querySelector('#buy-auth-state'),
  tradeCurrentPrice: document.querySelector('#trade-current-price'),
  tradeAssetSelect: document.querySelector('#trade-asset-select'),
  tradePriceDelta: document.querySelector('#trade-price-delta'),
  walletSparkline: document.querySelector('#wallet-sparkline'),
  formBuy: document.querySelector('#form-buy'),
  buyAmount: document.querySelector('#buy-amount'),
  buyAvailableCash: document.querySelector('#buy-available-cash'),
  buyPreviewPrice: document.querySelector('#buy-preview-price'),
  buyPreviewQty: document.querySelector('#buy-preview-qty'),
  btnSubmitBuy: document.querySelector('#btn-submit-buy'),
};

let currentAccount = null;
let currentPrice = 0;
let selectedAssetId = 'SIM';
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

function updateBuyPreview() {
  const val = Number(elements.buyAmount.value) || 0;
  elements.buyPreviewPrice.textContent = currentPrice > 0 ? money(currentPrice) : '—';
  if (val > 0 && currentPrice > 0) {
    const estQty = val / currentPrice;
    elements.buyPreviewQty.textContent = `~ ${number(estQty, 6)} ativos`;
  } else {
    elements.buyPreviewQty.textContent = '0,000000 ativos';
  }
}

function renderAccount(account) {
  currentAccount = account;
  if (!account) {
    renderGuestState();
    return;
  }
  renderAuthState();
  elements.buyAvailableCash.textContent = money(account.balance);
  updateBuyPreview();
}

elements.buyAmount.addEventListener('input', updateBuyPreview);

document.querySelectorAll('[data-buy-val]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const addVal = Number(btn.dataset.buyVal) || 0;
    const current = Number(elements.buyAmount.value) || 0;
    const maxAllowed = Math.min(5000, currentAccount ? currentAccount.balance : 5000);
    const newVal = Math.min(maxAllowed, current + addVal);
    elements.buyAmount.value = newVal > 0 ? newVal.toFixed(2) : '';
    updateBuyPreview();
  });
});

document.querySelectorAll('[data-buy-pct]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!currentAccount) return;
    const pct = Number(btn.dataset.buyPct) || 0;
    const maxVal = Math.min(5000, currentAccount.balance * pct);
    elements.buyAmount.value = maxVal > 0 ? maxVal.toFixed(2) : '';
    updateBuyPreview();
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
      updateBuyPreview();
    }
  } catch {
    // Falha silenciosa no refresh contínuo de cotação
  }
}

elements.tradeAssetSelect.addEventListener('change', () => {
  selectedAssetId = elements.tradeAssetSelect.value || 'SIM';
  syncWalletSubnavLinks(selectedAssetId);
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
    renderAccount(data.account);

    const { assetId } = await loadSelectableTickers(
      elements.tradeAssetSelect,
      selectedAssetId,
      { applyQueryParam: !hasAppliedInitialQuery },
    );
    hasAppliedInitialQuery = true;
    selectedAssetId = assetId;
    syncWalletSubnavLinks(selectedAssetId);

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

elements.formBuy.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = Number(elements.buyAmount.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    showFeedback('Informe um valor de compra válido maior que zero.', true);
    return;
  }

  elements.btnSubmitBuy.disabled = true;
  try {
    const data = await request('/orders/buy', {
      method: 'POST',
      body: JSON.stringify({
        amount,
        assetId: selectedAssetId,
        clientOrderId: createClientOrderId(),
      }),
    });
    renderAccount(data.account);
    elements.buyAmount.value = '';
    updateBuyPreview();
    showFeedback(`Compra concluída com sucesso! ${number(data.order.amount)} ativo(s) por ${money(data.order.total)}.`);
  } catch (error) {
    showFeedback(error.message, true);
  } finally {
    elements.btnSubmitBuy.disabled = false;
  }
});

refreshAll();
window.setInterval(refreshAll, 3000);
