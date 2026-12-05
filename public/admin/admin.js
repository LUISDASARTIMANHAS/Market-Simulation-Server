import { money, number, formatTime, request, setConnectionState, saveApiKey } from '/src/js/common.js';

const content = document.querySelector('#admin-content');
const feedback = document.querySelector('#backup-feedback');
const fileInput = document.querySelector('#import-file');
const fileName = document.querySelector('#import-file-name');
const restoreButton = document.querySelector('#import-backup');
const accountsBody = document.querySelector('#accounts-table-body');
const accountsFeedback = document.querySelector('#accounts-feedback');
const accountKey = document.querySelector('#account-key');
const accountKeyBox = document.querySelector('#account-key-box');
const keyCardTitle = document.querySelector('#key-card-title');
const keyCardWarning = document.querySelector('#key-card-warning');
const keyDisplayInput = document.querySelector('#key-display-input');
const btnCopyKey = document.querySelector('#btn-copy-key');
const btnCloseKeyBox = document.querySelector('#btn-close-key-box');
const createUserForm = document.querySelector('#create-user-form');
const analyticsFeedback = document.querySelector('#analytics-feedback');
const analyticsLogsFeedback = document.querySelector('#analytics-logs-feedback');
const analyticsLogDate = document.querySelector('#analytics-log-date');
const analyticsLogFilters = document.querySelector('#analytics-log-filters');
const analyticsRefreshButton = document.querySelector('#refresh-analytics');

let currentAdminAccountId = null;

function showAccountsFeedback(message, isError = false) {
  accountsFeedback.textContent = message;
  accountsFeedback.classList.toggle('error', isError);
  accountsFeedback.hidden = !message;
}

function showAccountKey(message) {
  if (accountKey) {
    accountKey.textContent = message;
    accountKey.hidden = !message;
  }
}

function displayKey(username, apiKey, warning, isSelf = false) {
  if (keyDisplayInput) keyDisplayInput.value = apiKey;
  if (keyCardTitle) {
    keyCardTitle.textContent = isSelf
      ? `Sua Nova Chave (@${username})`
      : `Nova Chave de @${username}`;
  }
  if (keyCardWarning) {
    keyCardWarning.textContent = warning || 'Guarde a chave agora. Ela não será exibida novamente.';
  }
  if (accountKeyBox) {
    accountKeyBox.hidden = false;
    accountKeyBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  showAccountKey(`Chave de API de ${username} (mostrada apenas agora): ${apiKey}`);
}

function hideKeyBox() {
  if (accountKeyBox) accountKeyBox.hidden = true;
  if (keyDisplayInput) keyDisplayInput.value = '';
  showAccountKey('');
}

btnCopyKey?.addEventListener('click', async () => {
  if (!keyDisplayInput?.value) return;
  try {
    await navigator.clipboard.writeText(keyDisplayInput.value);
    const originalText = btnCopyKey.textContent;
    btnCopyKey.textContent = 'Copiada!';
    setTimeout(() => { btnCopyKey.textContent = originalText; }, 2000);
  } catch {
    keyDisplayInput.select();
    document.execCommand('copy');
    const originalText = btnCopyKey.textContent;
    btnCopyKey.textContent = 'Copiada!';
    setTimeout(() => { btnCopyKey.textContent = originalText; }, 2000);
  }
});

btnCloseKeyBox?.addEventListener('click', () => {
  hideKeyBox();
});

function roleLabel(isAdmin) {
  return isAdmin ? 'Administrador' : 'Usuário';
}

function renderAccounts(accounts) {
  if (!accounts.length) {
    accountsBody.innerHTML = '<tr><td colspan="6" class="empty-cell">Nenhuma conta cadastrada.</td></tr>';
    return;
  }
  accountsBody.replaceChildren(...accounts.map((account) => {
    const row = document.createElement('tr');
    row.dataset.accountId = account.accountId;
    const isSelf = currentAdminAccountId && account.accountId === currentAdminAccountId;
    row.innerHTML = `
      <td><input class="account-username" value="${account.username.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" aria-label="Nome de usuário de ${account.username}"></td>
      <td><label class="admin-role-label"><input class="account-is-admin" type="checkbox" ${account.isAdmin ? 'checked' : ''}> ${roleLabel(account.isAdmin)}</label></td>
      <td>${money(account.balance)}</td>
      <td>${account.assetBalance}</td>
      <td>${formatTime(account.createdAt)}</td>
      <td>
        <div class="admin-actions">
          <button class="button button-secondary save-account" type="button">Salvar</button>
          <button class="button button-secondary rotate-account" type="button" title="Regenerar chave de API desta conta">Regenerar Chave</button>
          <button class="button button-danger delete-account" type="button" ${isSelf ? 'disabled title="Você não pode excluir a sua própria conta."' : ''}>Excluir</button>
        </div>
      </td>`;
    return row;
  }));
}

async function loadAccounts() {
  const data = await request('/admin/accounts');
  renderAccounts(data.accounts || []);
}

function formatCount(value) {
  return new Intl.NumberFormat('pt-BR').format(value || 0);
}

function formatMegabytes(value) {
  return `${((Number(value) || 0) / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(value) {
  return Number.isFinite(value) ? `${number(value, 2)} ms` : 'Sem dados';
}

function setAnalyticsFeedback(node, message, isError = false) {
  node.textContent = message;
  node.classList.toggle('error', isError);
  node.hidden = !message;
}

function appendCell(row, value, className = '') {
  const cell = document.createElement('td');
  cell.textContent = value === null || value === undefined || value === '' ? 'Não informado' : String(value);
  if (className) cell.className = className;
  row.append(cell);
  return cell;
}

const LOG_TYPE_LABELS = {
  http: 'HTTP / API',
  sync: 'Sincronização',
  operations: 'Operações do servidor',
};

const LOG_FIELD_LABELS = {
  accountId: 'Conta',
  amount: 'Quantidade',
  baseRevision: 'Revisão base',
  category: 'Categoria',
  created: 'Criado',
  durationMs: 'Duração',
  endpoint: 'Endpoint',
  errorCode: 'Código de erro',
  filePath: 'Arquivo',
  impactPercent: 'Impacto (%)',
  ip: 'IP',
  ipSource: 'Origem do IP',
  localRevision: 'Revisão local',
  masterUrl: 'Servidor master',
  message: 'Mensagem',
  method: 'Método',
  nodeId: 'ID do node',
  orderId: 'Ordem',
  path: 'Rota',
  price: 'Preço',
  requestBytes: 'Dados enviados/recebidos',
  responseBytes: 'Resposta enviada/recebida',
  revision: 'Revisão',
  role: 'Função',
  side: 'Lado',
  socketIp: 'IP da conexão',
  statusCode: 'Status HTTP',
  syncMode: 'Modo de sincronização',
  total: 'Total',
  transferDirection: 'Direção',
  username: 'Usuário',
};

function getLogType(event) {
  if (typeof event !== 'string') return 'operations';
  if (event.startsWith('http.') || event.startsWith('api.')) return 'http';
  if (event.startsWith('market_sync.') || event.startsWith('cluster.')) return 'sync';
  return 'operations';
}

function formatLogFieldValue(key, value, type) {
  if (value === null || value === undefined || value === '') return null;
  if (key === 'requestBytes') {
    const direction = type === 'sync' ? 'enviados' : 'recebidos';
    return `${formatMegabytes(value)} ${direction}`;
  }
  if (key === 'responseBytes') {
    const direction = type === 'sync' ? 'recebidos' : 'enviados';
    return `${formatMegabytes(value)} ${direction}`;
  }
  if (key === 'durationMs') return formatDuration(value);
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function getLogSummaryKeys(type) {
  if (type === 'http') {
    return ['method', 'path', 'ip', 'statusCode', 'requestBytes', 'responseBytes', 'durationMs'];
  }
  if (type === 'sync') {
    return [
      'nodeId',
      'method',
      'endpoint',
      'transferDirection',
      'requestBytes',
      'responseBytes',
      'statusCode',
      'durationMs',
      'revision',
      'baseRevision',
    ];
  }
  return [
    'accountId',
    'username',
    'orderId',
    'side',
    'amount',
    'price',
    'total',
    'category',
    'impactPercent',
    'revision',
    'operation',
    'errorCode',
    'message',
  ];
}

function createLogFields(entry, type, keys, className = 'log-field-list') {
  const fields = document.createElement('dl');
  fields.className = className;
  for (const key of keys) {
    const value = formatLogFieldValue(key, entry[key], type);
    if (value === null) continue;
    const label = document.createElement('dt');
    label.textContent = LOG_FIELD_LABELS[key] || key.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    const content = document.createElement('dd');
    content.textContent = value;
    fields.append(label, content);
  }
  return fields;
}

function renderLogSummary(entry, type) {
  const metadataKeys = new Set(['timestamp', 'level', 'event']);
  let keys = getLogSummaryKeys(type).filter((key) => (
    entry[key] !== null && entry[key] !== undefined && entry[key] !== ''
  ));
  if (!keys.length) {
    keys = Object.keys(entry)
      .filter((key) => !metadataKeys.has(key) && entry[key] !== null && entry[key] !== '')
      .slice(0, 4);
  }
  const summaryCell = document.createElement('td');
  summaryCell.className = 'log-summary-cell';
  const fields = createLogFields(entry, type, keys, 'log-summary-list');
  if (fields.childElementCount) {
    summaryCell.append(fields);
  } else {
    summaryCell.textContent = 'Evento sem campos adicionais.';
  }
  return summaryCell;
}

function renderLogDetails(entry, type) {
  const fields = Object.keys(entry)
    .filter((key) => !['timestamp', 'level', 'event'].includes(key))
    .filter((key) => entry[key] !== null && entry[key] !== undefined && entry[key] !== '');
  const cell = document.createElement('td');
  cell.className = 'log-details';
  if (!fields.length) {
    cell.textContent = 'Sem campos adicionais.';
    return cell;
  }
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `Ver ${fields.length} campos registrados`;
  details.append(summary, createLogFields(entry, type, fields));
  cell.append(details);
  return cell;
}

function appendEmptyRow(body, columns, message) {
  const row = document.createElement('tr');
  const cell = document.createElement('td');
  cell.colSpan = columns;
  cell.className = 'empty-cell';
  cell.textContent = message;
  row.append(cell);
  body.replaceChildren(row);
}

function renderAnalytics(data) {
  const summary = data.summary || {};
  document.querySelector('#metric-requests').textContent = formatCount(summary.requests);
  document.querySelector('#metric-errors').textContent = formatCount(summary.errors);
  document.querySelector('#metric-received').textContent = formatMegabytes(summary.bytesReceived);
  document.querySelector('#metric-sent').textContent = formatMegabytes(summary.bytesSent);
  document.querySelector('#metric-duration').textContent = formatDuration(summary.averageDurationMs);

  const dailyBody = document.querySelector('#analytics-daily-body');
  if (!data.daily?.length) {
    appendEmptyRow(dailyBody, 5, 'Ainda não há métricas de tráfego nos logs.');
  } else {
    dailyBody.replaceChildren(...data.daily.map((day) => {
      const row = document.createElement('tr');
      appendCell(row, day.date);
      appendCell(row, formatCount(day.requests));
      appendCell(row, formatCount(day.errors));
      appendCell(row, formatMegabytes(day.bytesReceived));
      appendCell(row, formatMegabytes(day.bytesSent));
      return row;
    }));
  }

  const routesBody = document.querySelector('#analytics-routes-body');
  if (!data.topRoutes?.length) {
    appendEmptyRow(routesBody, 2, 'Ainda não há rotas registradas.');
  } else {
    routesBody.replaceChildren(...data.topRoutes.map((route) => {
      const row = document.createElement('tr');
      appendCell(row, route.route);
      appendCell(row, formatCount(route.requests));
      return row;
    }));
  }

  const dates = data.availableDates || [];
  const selectedDate = analyticsLogDate.value;
  const options = dates.map((date) => {
    const option = document.createElement('option');
    option.value = date;
    option.textContent = date;
    return option;
  });
  if (!options.length) {
    const option = document.createElement('option');
    option.value = new Date().toISOString().slice(0, 10);
    option.textContent = `${option.value} (sem arquivo)`;
    options.push(option);
  }
  analyticsLogDate.replaceChildren(...options);
  if (dates.includes(selectedDate)) analyticsLogDate.value = selectedDate;
}

function renderAnalyticsLogs(data) {
  const body = document.querySelector('#analytics-logs-body');
  if (!data.entries?.length) {
    appendEmptyRow(body, 6, 'Nenhum registro corresponde aos filtros selecionados.');
  } else {
    body.replaceChildren(...data.entries.map((entry) => {
      const row = document.createElement('tr');
      appendCell(row, entry.timestamp && Number.isFinite(Date.parse(entry.timestamp))
        ? formatTime(entry.timestamp)
        : 'Data inválida');
      const levelCell = appendCell(row, entry.level);
      levelCell.classList.add(`log-level-${String(entry.level || '').toLowerCase()}`);
      const type = getLogType(entry.event);
      appendCell(row, LOG_TYPE_LABELS[type]);
      appendCell(row, entry.event);
      row.append(renderLogSummary(entry, type), renderLogDetails(entry, type));
      return row;
    }));
  }

  const notes = [`${formatCount(data.entries?.length)} de ${formatCount(data.total)} registros`];
  if (data.hasMore) notes.push('limite de exibição atingido');
  if (data.truncated) notes.push('arquivo limitado aos 2 MB mais recentes');
  if (data.invalidLines) notes.push(`${formatCount(data.invalidLines)} linha(s) ignorada(s)`);
  document.querySelector('#analytics-log-summary').textContent = notes.join(' | ');
}

async function loadAnalyticsLogs() {
  const params = new URLSearchParams({
    date: analyticsLogDate.value,
    level: document.querySelector('#analytics-log-level').value,
    type: document.querySelector('#analytics-log-type').value,
    search: document.querySelector('#analytics-log-search').value.trim(),
    limit: '100',
  });
  setAnalyticsFeedback(analyticsLogsFeedback, '');
  appendEmptyRow(document.querySelector('#analytics-logs-body'), 6, 'Carregando logs…');
  try {
    const data = await request(`/admin/analytics/logs?${params}`);
    renderAnalyticsLogs(data);
  } catch (error) {
    appendEmptyRow(document.querySelector('#analytics-logs-body'), 6, 'Não foi possível carregar os logs.');
    setAnalyticsFeedback(analyticsLogsFeedback, error.message, true);
  }
}

async function loadAnalytics() {
  analyticsRefreshButton.disabled = true;
  setAnalyticsFeedback(analyticsFeedback, '');
  try {
    const data = await request('/admin/analytics');
    renderAnalytics(data);
    await loadAnalyticsLogs();
    if (data.truncatedFiles) {
      setAnalyticsFeedback(
        analyticsFeedback,
        `${formatCount(data.truncatedFiles)} arquivo(s) de log foram limitados aos 2 MB mais recentes.`,
      );
    }
  } catch (error) {
    setAnalyticsFeedback(analyticsFeedback, error.message, true);
  } finally {
    analyticsRefreshButton.disabled = false;
  }
}

function showFeedback(message, isError = false) {
  feedback.textContent = message;
  feedback.classList.toggle('error', isError);
  feedback.hidden = !message;
}

async function requireAdmin() {
  try {
    const data = await request('/account');
    if (!data.account?.isAdmin) throw new Error('Acesso administrativo necessário.');
    currentAdminAccountId = data.account.accountId;
    content.hidden = false;
    setConnectionState(true, 'Administrador conectado');
    await loadAccounts();
    await loadAnalytics();
  } catch {
    window.location.replace('/wallet');
  }
}

analyticsLogFilters.addEventListener('submit', (event) => {
  event.preventDefault();
  loadAnalyticsLogs();
});

analyticsRefreshButton.addEventListener('click', loadAnalytics);

createUserForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = createUserForm.querySelector('button[type="submit"]');
  const username = document.querySelector('#new-username').value;
  const isAdmin = document.querySelector('#new-is-admin').checked;
  submitButton.disabled = true;
  showAccountsFeedback('');
  hideKeyBox();
  try {
    const data = await request('/admin/accounts', { method: 'POST', body: JSON.stringify({ username, isAdmin }) });
    createUserForm.reset();
    showAccountsFeedback(`Conta ${data.account.username} criada com sucesso.`);
    displayKey(data.account.username, data.apiKey, data.warning, false);
    await loadAccounts();
  } catch (error) {
    showAccountsFeedback(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

accountsBody.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const row = button.closest('tr');
  const accountId = row?.dataset.accountId;
  if (!accountId) return;

  if (button.classList.contains('delete-account')) {
    const username = row.querySelector('.account-username').value;
    if (!window.confirm(`Excluir a conta "${username}"? As negociações desta conta também serão removidas.`)) return;
    button.disabled = true;
    showAccountsFeedback('');
    try {
      await request(`/admin/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
      showAccountsFeedback(`Conta ${username} excluída.`);
      await loadAccounts();
    } catch (error) {
      showAccountsFeedback(error.message, true);
      button.disabled = false;
    }
    return;
  }

  if (button.classList.contains('rotate-account')) {
    const username = row.querySelector('.account-username').value;
    const isSelf = currentAdminAccountId && accountId === currentAdminAccountId;
    const confirmMessage = isSelf
      ? `Atenção: Você está prestes a regenerar a sua própria chave de administrador ("${username}"). A chave anterior será revogada e sua sessão local será atualizada automaticamente com a nova chave. Deseja continuar?`
      : `Regenerar a chave de API da conta "${username}"? A chave atual deixará de funcionar imediatamente.`;

    if (!window.confirm(confirmMessage)) return;

    button.disabled = true;
    showAccountsFeedback('');
    hideKeyBox();

    try {
      const data = await request('/account/rotate-key', {
        method: 'POST',
        body: JSON.stringify({ accountId }),
      });

      if (isSelf) {
        saveApiKey(data.apiKey);
        showAccountsFeedback(`Sua chave administrativa foi regenerada com sucesso e a sessão local foi atualizada.`);
      } else {
        showAccountsFeedback(`Chave de API da conta "${data.account?.username || username}" regenerada com sucesso.`);
      }

      displayKey(data.account?.username || username, data.apiKey, data.warning, isSelf);
      await loadAccounts();
    } catch (error) {
      showAccountsFeedback(error.message, true);
    } finally {
      button.disabled = false;
    }
    return;
  }

  if (button.classList.contains('save-account')) {
    button.disabled = true;
    showAccountsFeedback('');
    try {
      const username = row.querySelector('.account-username').value;
      const isAdmin = row.querySelector('.account-is-admin').checked;
      await request(`/admin/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ username, isAdmin }),
      });
      showAccountsFeedback(`Conta ${username} atualizada.`);
      await loadAccounts();
    } catch (error) {
      showAccountsFeedback(error.message, true);
      button.disabled = false;
    }
  }
});

document.querySelector('#export-backup').addEventListener('click', () => {
  window.location.assign('/api/backup');
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  fileName.hidden = !file;
  restoreButton.disabled = !file;
  fileName.textContent = file ? `Arquivo selecionado: ${file.name}` : '';
  showFeedback('');
});

restoreButton.addEventListener('click', async () => {
  const file = fileInput.files[0];
  if (!file) return;
  restoreButton.disabled = true;
  restoreButton.textContent = 'Restaurando…';
  try {
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw new Error('Arquivo inválido: não é um JSON válido.');
    }
    const result = await request('/backup/restore', { method: 'POST', body: JSON.stringify(backup) });
    showFeedback(`Restauração concluída: ${result.accountsCount} conta(s), ${result.historyTicksCount} ticks e preço atual de ${money(result.currentPrice)}.`);
    fileInput.value = '';
    fileName.hidden = true;
  } catch (error) {
    showFeedback(`Erro na restauração: ${error.message}`, true);
  } finally {
    restoreButton.disabled = !fileInput.files[0];
    restoreButton.textContent = 'Restaurar banco';
  }
});

requireAdmin();
