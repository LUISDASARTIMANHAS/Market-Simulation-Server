# Guia de Instalação e Configuração

Este documento apresenta os requisitos, as instruções de instalação e execução, a referência completa de variáveis de ambiente e a configuração de rede e proxy do **Market Simulation Server**.

---

## 1. Requisitos do Sistema

- **Node.js**: versão 20.0.0 ou superior (suporte nativo a ES Modules).
- **Gerenciador de Pacotes**: npm 10+ (incluído com o Node.js).
- **Docker e Docker Compose** (opcional, para execução conteinerizada ou em cluster).
- **Sistema Operacional**: Linux, macOS ou Windows (com PowerShell ou CMD).

---

## 2. Instalação e Execução Local

### 2.1 Clonar e Instalar Dependências

No terminal, navegue até a pasta do projeto e instale as dependências:

```bash
git clone https://github.com/seu-usuario/market-simulation-server.git
cd market-simulation-server
npm install
```

### 2.2 Modos de Execução

- **Modo Produção / Padrão**:
  Inicia o servidor com Node.js puro na porta configurada (padrão `3001`):
  ```bash
  npm start
  ```

- **Modo Desenvolvimento com Auto-Reload**:
  Utiliza o nodemon para reiniciar o processo automaticamente sempre que arquivos em `src/` forem alterados:
  ```bash
  npm run dev
  ```

- **Atalho no Windows**:
  Execute o arquivo em lote:
  ```cmd
  start.cmd
  ```

### 2.3 Acesso aos Painéis Web

Após a inicialização do servidor, acesse no navegador:

- **Dashboard do Mercado**: `http://localhost:3001/` (ou `/dashboard.html`)  
  Acompanhamento de cotações em tempo real, gráfico de preços, eventos econômicos, volume e histórico público de negociações.

- **Login e Cadastro**: `http://localhost:3001/login.html`  
  Página dedicada para criar uma carteira virtual ou conectar-se via chave de API (salva de forma persistente no `localStorage`).

- **Carteira & Operações**: `http://localhost:3001/wallet.html`  
  Visualização detalhada do patrimônio líquido, painel dedicado para compra e venda de ativos (com prévia em tempo real e atalhos de saldo) e histórico completo de movimentações com filtros por tipo.

- **Painel Administrativo**: `http://localhost:3001/admin.html`  
  Permite a administradores autenticados visualizar todas as contas cadastradas, criar contas com privilégios específicos, alterar nomes de usuário, promover/rebaixar permissões e excluir contas.

No terminal, a inicialização exibe um resumo em colunas com porta, papel do servidor, sincronização, limites de transferência e caminhos de dados/logs. O mesmo resumo é gravado no arquivo de log; tokens e chaves não são exibidos.

---

### 2.4 Preparar o banco PostgreSQL

Por padrão, PostgreSQL é o armazenamento primário e o conector usa o banco `market-simulation-server`. Configure a variável `POSTGRES_CONNECTION_STRING` (ou `DATABASE_URL`/`CONNECTION_STRING`) com a conexão e crie o banco e as tabelas usando os arquivos [`sql/postgres-create-database.sql`](../sql/postgres-create-database.sql) e [`sql/postgres-init.sql`](../sql/postgres-init.sql), respectivamente.

No pgAdmin/Query Tool:

1. Conecte ao banco administrativo `postgres` e execute `postgres-create-database.sql`.
2. Conecte-se ao novo banco `market-simulation-server` e execute `postgres-init.sql`.

Pelo terminal, os comandos equivalentes são:

```bash
psql -d postgres -v ON_ERROR_STOP=1 -f sql/postgres-create-database.sql
psql -d market-simulation-server -v ON_ERROR_STOP=1 -f sql/postgres-init.sql
```

O usuário PostgreSQL precisa ter permissão para criar o banco. Execute o script de criação do banco apenas uma vez; o script das tabelas pode ser executado novamente. Os scripts criam somente o schema. Na primeira inicialização do servidor, o conteúdo já existente em `data/` é importado uma vez, adicionando somente chaves ausentes; registros que já existam no banco prevalecem. O estado atual do banco passa a ser a fonte autoritativa.

Para usar MongoDB, defina `MARKET_DATABASE_DRIVER=mongo` e configure `MONGO_CONNECTION_STRING`. Na inicialização, o servidor cria índices únicos para as chaves naturais do modelo; duplicatas preexistentes nessas chaves impedem a inicialização e precisam ser resolvidas. A seleção padrão é PostgreSQL quando `MARKET_DATABASE_DRIVER` estiver ausente ou vazio.

## 3. Execução com Docker e Docker Compose

O projeto já possui configuração pronta para execução conteinerizada.

### 3.1 Construir a Imagem Localmente

```bash
docker build -t market-simulation-server:latest .
```
*(No Windows, você também pode executar `docker-build.cmd`)*

### 3.2 Executar com Docker Compose (Modo Standalone)

Para iniciar o servidor com o arquivo `compose.yaml`:

```bash
docker compose up -d --build
```

O arquivo `compose.yaml`:
- Mapeia o diretório local `./data` para `/app/data` no contêiner, mantendo o cache JSON, backups e logs locais.
- Configura limites de recursos (0.50 CPU e 512MB de memória).
- Expõe a porta do servidor para o host.

Para verificar os logs do contêiner:
```bash
docker compose logs -f
```

Para parar o contêiner:
```bash
docker compose down
```

---

## 4. Variáveis de Ambiente

Crie um arquivo `.env` na raiz do projeto (use `env.example` como modelo) para personalizar o comportamento do servidor:

| Variável | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `MARKET_DATABASE_DRIVER` | String | `postgres` | Repositório do conector: `postgres` ou `mongo`. Se omitido ou vazio, usa PostgreSQL; qualquer outro valor encerra a inicialização com erro. |
| `POSTGRES_CONNECTION_STRING` | URL | *(obrigatória para PostgreSQL)* | URI de conexão PostgreSQL. O conector usa o banco `market-simulation-server`. Também aceita `DATABASE_URL` ou `CONNECTION_STRING` quando a variável específica não estiver definida. |
| `MONGO_CONNECTION_STRING` | URL | *(obrigatória para MongoDB)* | URI de conexão MongoDB usada quando `MARKET_DATABASE_DRIVER=mongo`; o banco selecionado pelo conector é `market-simulation-server`. |
| `MARKET_PORT` | Inteiro | `3001` | Porta TCP na qual o servidor HTTP receberá conexões. |
| `MARKET_SIMULATION_SERVER_PORT` | Inteiro | *(alternativa; usada somente se `MARKET_PORT` estiver ausente)* | Nome compatível com versões anteriores para configurar a porta HTTP. |
| `DISCORD_LOGS_WEBHOOK_URL` | URL | *(desabilitado)* | Webhook opcional que recebe o host, o sistema operacional e os dados de inicialização, incluindo a resposta de `https://ifconfig.me/all`. |
| `MARKET_STATE_FILE` | Caminho | `data/market-state.json` | Caminho legado usado para migração e compatibilidade do cache JSON de estado. |
| `MARKET_DATA_DIR` | Caminho | `data` | Diretório raiz onde residem as coleções do cache JSON. |
| `MARKET_LOG_DIRECTORY` | Caminho | `data/logs` | Diretório onde os arquivos de logs estruturados em JSON são gravados. |
| `MARKET_ADMIN_TOKEN` | String | *(Gerado dinamicamente)* | Token estático para a conta de administração do sistema. Se omitido, uma chave única é gerada e exibida no console a cada inicialização. |
| `TRUST_PROXY` | String | *(Desabilitado)* | Proxies/sub-redes confiáveis para resolver o IP real via `X-Forwarded-For` (ex: `loopback`, `127.0.0.1` ou CIDR do proxy). |
| `MARKET_EVENT_MIN_INTERVAL_MS` | Inteiro | `60000` (60s) | Intervalo mínimo aleatório entre eventos macroeconômicos simulados (em milissegundos). |
| `MARKET_EVENT_MAX_INTERVAL_MS` | Inteiro | `120000` (120s) | Intervalo máximo aleatório entre eventos macroeconômicos simulados (em milissegundos). |
| `MARKET_SERVER_NAME` | String | *(Hostname)* | Nome de exibição da instância incluído em `meta.server.name` e nas mensagens de erro. |
| `MARKET_SYNC_ROLE` | String | `standalone` | Papel do servidor no cluster: `standalone`, `master` ou `node`. |
| `MARKET_SYNC_MASTER_URL` | URL | `""` | URL base do servidor Master (obrigatório se `MARKET_SYNC_ROLE=node`). |
| `MARKET_SYNC_TOKEN` | String | `""` | Chave secreta compartilhada entre nós e o master para autenticação do cabeçalho `X-Market-Sync-Token`. |
| `MARKET_NODE_ID` | String | *(Hostname)* | Identificador único deste nó perante o master. |
| `MARKET_NODE_PUBLIC_URL` | URL | `""` | URL pública acessível deste nó para atalho de navegação no master. |
| `MARKET_NODE_SYNC_MODE` | String | `bidirectional` | Modo de sincronização do nó: `bidirectional` (envia e recebe) ou `receive-only` (apenas recebe). |
| `MARKET_SYNC_INTERVAL_SECONDS` | Inteiro | `10` | Intervalo em segundos para reconciliação periódica com o master. |
| `MARKET_SYNC_TIMEOUT_MS` | Inteiro | `30000` (30s) | Tempo limite (em milissegundos) para requisições HTTP de sincronização entre nodes e master. |

O `server.js` é o núcleo da aplicação: configura o Express, aplica `applyAutoMiddlewares(app)`, monta os gerenciadores e inicia o estado, a sincronização e o ticker. O `pages.js` é registrado antes dos middlewares automáticos; ele serve a homepage, redireciona URLs antigas terminadas em `.html` e disponibiliza os arquivos de `public/`. O `rotas-manager.js` compõe as rotas de funcionalidades com o prefixo `/api` já incluído e o fallback `notfound(res)` da biblioteca. Por isso, o servidor o monta na raiz do Express, sem adicionar outro prefixo `/api`; caminhos que não correspondem a páginas, arquivos estáticos ou endpoints cadastrados terminam na página HTML 404 da biblioteca. Os clientes web enviam `X-Nonce` e `X-Timestamp`. Na inicialização, o servidor usa `fetchGetAsync` para consultar `https://ifconfig.me/all`; se `DISCORD_LOGS_WEBHOOK_URL` estiver definido, envia os dados dessa consulta e do host usando `discordLogs`.


---

## 5. Configuração de Proxy Reverso e Segurança

Se o servidor estiver hospedado atrás de um proxy reverso (Nginx, Traefik, Caddy, Cloudflare ou AWS ALB):

1. **Defina `TRUST_PROXY`**:
   O sistema utiliza o endereço IP do cliente para aplicar políticas de limitação de taxa (*rate limiting*). Se `TRUST_PROXY` não for configurado ou configurado de forma insegura, o rate limit poderá bloquear o IP do próprio proxy ou falhar.
   Exemplo no `.env`:
   ```env
   TRUST_PROXY=loopback
   ```
   Se os logs mostrarem `::1`, a conexão chegou pelo loopback IPv6; isso não é o IP público do cliente. Para obter o endereço original atrás de um proxy, configure `TRUST_PROXY` com o endereço ou a sub-rede exata do proxy e certifique-se de que ele encaminha `X-Forwarded-For`.
   > [!WARNING]
   > Nunca use `TRUST_PROXY=true` indiscriminadamente em redes abertas, pois isso permite que clientes forjem o cabeçalho `X-Forwarded-For`.

2. **Terminação SSL/TLS**:
   Em ambiente de produção, nunca exponha a API em HTTP puro. Termine o tráfego HTTPS no proxy reverso e encaminhe as requisições seguras ao servidor local.

---

## 6. Verificação e Testes

Para garantir a integridade dos dados e a consistência das operações financeiras e de concorrência:

- **Executar a suíte de testes automatizados**:
  ```bash
  npm test
  ```

- **Executar o script de migração de banco de dados**:
  ```bash
  npm run migrate
  ```

