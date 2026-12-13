
/**
 * Configurações gerais da API e do armazenamento da chave de autenticação.
 */
const API_BASE = '/api';
const API_KEY_STORAGE = 'market-test-client-api-key';

// Token utilizado quando não existe uma chave de API cadastrada.
const PUBLIC_API_AUTHORIZATION = 'Bearer PUBLIC-API-KEY';

/**
 * Formata um valor numérico como moeda.
 *
 * @param {number} value - Valor monetário a ser formatado.
 * @returns {string} Valor formatado conforme o padrão brasileiro.
 */
const money = (value) => new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
}).format(value);

/**
 * Formata um número respeitando o limite de casas decimais.
 *
 * @param {number} value - Número que será formatado.
 * @param {number} maximumFractionDigits - Quantidade máxima de casas decimais.
 * @returns {string} Número formatado.
 */
const number = (value, maximumFractionDigits = 6) => new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits,
}).format(value);

/**
 * Converte uma data para o formato brasileiro.
 *
 * Retorna um travessão quando não existe uma data informada.
 *
 * @param {string|number|Date|null} value - Data que será formatada.
 * @returns {string} Data formatada ou travessão.
 */
const formatTime = (value) => value
  ? new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date(value))
  : '—';

/**
 * Gera um identificador aleatório criptograficamente seguro.
 *
 * Utiliza a API Web Crypto para produzir 16 bytes aleatórios,
 * convertidos posteriormente em uma representação hexadecimal.
 *
 * Esse identificador é utilizado como nonce para diferenciar
 * cada requisição enviada ao servidor.
 *
 * @returns {string} Identificador hexadecimal de 32 caracteres.
 * @throws {Error} Caso o navegador não ofereça geração segura de números aleatórios.
 */
function createRequestNonce() {
  const cryptoApi = globalThis.crypto;

  // Verifica se o navegador disponibiliza o gerador criptográfico.
  if (!cryptoApi?.getRandomValues) {
    throw new Error('Este navegador não oferece geração segura de identificadores.');
  }

  // Gera 128 bits de dados aleatórios.
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));

  // Converte cada byte para hexadecimal, preservando dois caracteres.
  return Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

/**
 * Executa uma requisição HTTP para a API.
 *
 * Adiciona automaticamente os cabeçalhos de autenticação,
 * identificação da requisição e controle temporal.
 *
 * Também verifica se a resposta HTTP e a resposta da aplicação
 * indicam sucesso antes de retornar os dados.
 *
 * @param {string} path - Caminho do endpoint da API.
 * @param {RequestInit} options - Opções adicionais da requisição HTTP.
 * @returns {Promise<any>} Dados retornados pela API.
 * @throws {Error} Caso ocorra uma falha HTTP ou lógica na API.
 */
async function request(path, options = {}) {
  // Inicializa os cabeçalhos preservando os informados pelo chamador.
  const headers = new Headers(options.headers || {});

  // Recupera a chave de autenticação armazenada no navegador.
  const apiKey = getApiKey();

  // Prioriza a chave cadastrada pelo usuário.
  if (apiKey) {
    headers.set('Authorization', `Bearer ${apiKey}`);
  } else if (!headers.has('Authorization')) {
    // Utiliza a autorização pública somente quando não existe outra.
    headers.set('Authorization', PUBLIC_API_AUTHORIZATION);
  }
  // Desativa o cache do servidor para evitar respostas antigas.
  headers.set('X-Disable-Cache', true);

  // Identificador único da requisição para proteção contra repetição.
  headers.set('X-Nonce', createRequestNonce());

  // Marca temporal da criação da requisição, em milissegundos.
  headers.set('X-Timestamp', String(Date.now()));

  // Define o formato JSON quando existe um corpo e o tipo não foi informado.
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Executa a requisição HTTP.
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  // Tenta interpretar a resposta como JSON.
  // Caso o servidor retorne conteúdo inválido ou vazio, utiliza um objeto vazio.
  const result = await response.json().catch(() => ({}));

  // Verifica tanto o status HTTP quanto o indicador de sucesso da aplicação.
  if (!response.ok || !result?.success) {
    throw new Error(
      result?.message ||
      result?.error ||
      `A solicitação falhou (HTTP ${response.status}).`
    );
  }

  // Retorna somente os dados da resposta.
  return result.data;
}

/**
 * Exibe uma mensagem de feedback na interface.
 *
 * @param {string} message - Mensagem que será apresentada.
 * @param {boolean} isError - Define se a mensagem representa um erro.
 * @returns {void}
 */
function showFeedback(message, isError = false) {
  const feedback = document.querySelector('#feedback');

  // Interrompe a execução caso o elemento não exista na página.
  if (!feedback) return;

  // Atualiza o conteúdo textual da mensagem.
  feedback.textContent = message;

  // Aplica ou remove a classe visual de erro.
  feedback.classList.toggle('error', isError);

  // Oculta o elemento quando não existe mensagem.
  feedback.hidden = !message;
}

/**
 * Armazena a chave de API no navegador.
 *
 * Prioriza o localStorage para manter a autenticação entre sessões.
 * Caso ele esteja indisponível, utiliza o sessionStorage como alternativa.
 *
 * @param {string} apiKey - Chave de autenticação da API.
 * @returns {void}
 */
function saveApiKey(apiKey) {
  try {
    // Armazena a chave de forma persistente.
    localStorage.setItem(API_KEY_STORAGE, apiKey);

    // Remove uma possível cópia temporária anterior.
    sessionStorage.removeItem(API_KEY_STORAGE);
  } catch {
    // Fallback caso localStorage esteja inacessível.
    sessionStorage.setItem(API_KEY_STORAGE, apiKey);
  }
}

/**
 * Remove a chave de API dos armazenamentos do navegador.
 *
 * Tenta limpar ambos os armazenamentos independentemente,
 * evitando que uma falha em um deles impeça a limpeza do outro.
 *
 * @returns {void}
 */
function clearApiKey() {
  try {
    localStorage.removeItem(API_KEY_STORAGE);
  } catch {}

  try {
    sessionStorage.removeItem(API_KEY_STORAGE);
  } catch {}
}

/**
 * Recupera a chave de API armazenada no navegador.
 *
 * Prioriza o localStorage. Caso encontre a chave no sessionStorage,
 * tenta migrá-la para o localStorage.
 *
 * @returns {string} Chave de API ou string vazia quando não encontrada.
 */
function getApiKey() {
  try {
    // Tenta recuperar primeiro a chave persistente.
    const key = localStorage.getItem(API_KEY_STORAGE);

    if (key) return key;

    // Caso não exista, procura no armazenamento temporário.
    const sessionKey = sessionStorage.getItem(API_KEY_STORAGE);

    if (sessionKey) {
      // Migra a chave temporária para o armazenamento persistente.
      localStorage.setItem(API_KEY_STORAGE, sessionKey);
      sessionStorage.removeItem(API_KEY_STORAGE);

      return sessionKey;
    }
  } catch {
    // Fallback quando o localStorage não estiver acessível.
    return sessionStorage.getItem(API_KEY_STORAGE) || '';
  }

  // Nenhuma chave de autenticação encontrada.
  return '';
}

/**
 * Atualiza o indicador visual de conexão com o mercado.
 *
 * Modifica o texto e as classes CSS responsáveis por representar
 * os estados de conexão e desconexão.
 *
 * @param {boolean} isConnected - Indica se existe conexão.
 * @param {string} message - Mensagem exibida quando conectado.
 * @returns {void}
 */
function setConnectionState(isConnected, message = 'Mercado conectado') {
  const statusNode = document.querySelector('#connection-status');
  const statusDot = document.querySelector('#connection-dot');

  // Atualiza o texto do status.
  if (statusNode) {
    statusNode.textContent = isConnected
      ? message
      : 'Sem conexão com o mercado';
  }

  // Atualiza as classes visuais do indicador.
  if (statusDot) {
    statusDot.classList.toggle('online', isConnected);
    statusDot.classList.toggle('offline', !isConnected);
  }
}

/**
 * Atualiza a navegação administrativa conforme as permissões do usuário.
 *
 * Consulta a conta autenticada e libera os links administrativos
 * somente quando a API confirma que o usuário possui privilégios.
 *
 * @returns {Promise<void>}
 */
async function updateAdminNavigation() {
  const adminLinks = document.querySelectorAll('[data-admin-link]');

  // Não executa a consulta se não houver links ou chave de API.
  if (!adminLinks.length || !getApiKey()) return;

  try {
    // Consulta os dados da conta autenticada.
    const data = await request('/account');

    // Libera os links caso a API confirme a permissão administrativa.
    if (data.account?.isAdmin) {
      adminLinks.forEach((link) => {
        link.hidden = false;
      });
    }
  } catch {
    // Mantém a navegação administrativa oculta para tokens inválidos
    // ou usuários sem autenticação válida.
  }
}

/**
 * Atualiza os links de autenticação conforme o estado da sessão.
 *
 * Quando o usuário não está autenticado, apresenta a opção de login.
 * Quando autenticado, apresenta seu nome de usuário e direciona
 * para a área da carteira.
 *
 * @returns {Promise<void>}
 */
async function updateAuthNavigation() {
  const authLinks = document.querySelectorAll('[data-auth-link]');

  // Não executa se a página não possuir elementos de autenticação.
  if (!authLinks.length) return;

  // Recupera a chave de autenticação.
  const key = getApiKey();

  // Configura a navegação para usuários não autenticados.
  if (!key) {
    authLinks.forEach((link) => {
      link.textContent = 'Entrar / Cadastro';
      link.href = '/login';
      link.classList.remove('logged-in');
    });

    return;
  }

  try {
    // Consulta a conta para validar a autenticação.
    const data = await request('/account');

    // Confirma a existência de um nome de usuário válido.
    if (data.account?.username) {
      authLinks.forEach((link) => {
        link.textContent = `@${data.account.username}`;
        link.href = '/wallet';
        link.classList.add('logged-in');
      });
    }
  } catch {
    // Em caso de falha na autenticação, apresenta a navegação pública.
    authLinks.forEach((link) => {
      link.textContent = 'Entrar / Cadastro';
      link.href = '/login';
      link.classList.remove('logged-in');
    });
  }
}

/**
 * Inicialização automática do módulo.
 *
 * Verifica a existência do objeto document antes de executar
 * as atualizações de navegação.
 *
 * Essa verificação permite que o módulo seja importado
 * em ambientes onde o DOM não está disponível.
 */
if (typeof document !== 'undefined') {
  updateAdminNavigation();
  updateAuthNavigation();
}

/**
 * Exporta as constantes e funções para utilização
 * em outros módulos JavaScript da aplicação.
 */
export {
  API_BASE,
  API_KEY_STORAGE,
  money,
  number,
  formatTime,
  request,
  showFeedback,
  saveApiKey,
  clearApiKey,
  getApiKey,
  setConnectionState,
  updateAdminNavigation,
  updateAuthNavigation,
};