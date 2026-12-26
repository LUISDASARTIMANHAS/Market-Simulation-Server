# Chaves de API, `key.bin` e Rotina de Migração

Este documento explica como o servidor armazena, valida, migra e recupera chaves de API (tokens `Bearer`), incluindo o funcionamento em ambientes `standalone` e cluster (`master` / `node`).

---

## 1. Como as chaves são armazenadas

O sistema utiliza **duas camadas complementares** de persistência:

| Local | Conteúdo | Papel |
| --- | --- | --- |
| `data/accounts.json` | Apenas `keyHash` (hash SHA-256 hexadecimal de 64 caracteres) | Identidade da conta e validação em tempo constante (`timingSafeEqual`). **Nunca** armazena a chave em texto puro. |
| `data/key.bin` (ou `KEY_STORE_PATH`) | Registro criptografado das chaves com `KEY_STORE_SECRET` | Armazenamento oficial do `apiKeyStore` da biblioteca `npm-package-nodejs-utils-lda` (`allowedRoutes`, `active`, `userId`, `label`, `metadata`). |

### Rotas permitidas por tipo de conta
- **Usuário comum (`isAdmin: false`)**: `["/api/account/*", "/api/orders/*"]`
- **Administrador (`isAdmin: true`)**: `null` (acesso total)

> **Regra de segurança:** chaves em texto puro e `keyHash` nunca são gravados em logs estruturados (`logger`) nem em arquivos de backup/log em texto simples.

---

## 2. Por que `key.bin` não pode ser reconstruído a partir de `accounts.json`

- O `keyHash` em `data/accounts.json` usa **SHA-256** (função unidirecional / irreversível).
- O `KEY_STORE_SECRET` **apenas criptografa/descriptografa** o arquivo `key.bin`. As chaves dos usuários **não** são derivadas desse segredo.
- Portanto, se uma conta existe em `data/accounts.json` mas não possui chave ativa em `data/key.bin`, **não é possível recuperar a chave antiga** — a migração precisa gerar uma nova chave criptograficamente segura, registrá-la no `key.bin` e atualizar o `keyHash` em `accounts.json`.

---

## 3. Fluxo para contas novas e `system_admin`

- **Contas novas** (`createAccountRecord` em `src/services/accountCreationService.js`): registram a chave automaticamente no `key.bin` via `registerAccountApiKey`.
- **Administrador do sistema** (`ensureAdministrator` em `src/services/marketSimulator.js`):
  - Criado uma única vez e reaproveitado em reinicializações (evitando duplicatas como `system_admin_2`).
  - Se `MARKET_ADMIN_TOKEN` não for informado na reinicialização, a chave existente é preservada (não é regenerada).
  - Se um novo `MARKET_ADMIN_TOKEN` válido (`>= 40` caracteres) for informado, a chave é rotacionada no `key.bin` com rollback automático em caso de falha de persistência.
  - Se o mesmo `MARKET_ADMIN_TOKEN` for mantido, o servidor garante apenas que ele esteja registrado no `key.bin`.

---

## 4. Migração automática na inicialização (`server.js`)

A rotina `migrateMissingApiKeys` (`src/services/apiKeyMigrationService.js`) executa **automaticamente** toda vez que o servidor sobe:

1. Roda logo após `marketSimulator.ensureAdministrator(process.env.MARKET_ADMIN_TOKEN)`.
2. **Apenas fora do modo `node`** (`standalone` e `master`).
3. Usa `skipSystemAdmin: true`, pois o `system_admin` já é gerenciado por `ensureAdministrator`.
4. Para cada conta em `data/accounts.json`:
   - Se já houver ao menos uma chave ativa em `key.bin` (`hasActiveRegisteredApiKey(accountId)`), a conta é **ignorada** (idempotente).
   - Se **não** houver chave ativa em `key.bin`, a rotina:
     1. Gera uma nova chave com `rotateAccountApiKey`.
     2. Registra a nova chave no `key.bin` com as rotas corretas (`allowedRoutes`).
     3. Persiste o novo `keyHash` em `data/accounts.json`.
     4. Atualiza `inMemory.keyHash` em `marketSimulator.accounts` (efeito imediato sem reiniciar).
     5. Em caso de erro ao salvar `accounts.json`, executa `restoreAccountApiKey` (rollback no `key.bin`).
5. Registra apenas os contadores no `logger` (`totalAccounts`, `migratedCount`, `failedCount`).
6. Exibe as novas chaves no `console.log` **apenas uma vez** quando houver contas migradas.

> **Atenção:** se o servidor `standalone` ou `master` subir sem o arquivo `data/key.bin` existente (criando um vazio), a migração automática entenderá que todas as contas estão sem chave e **rotacionará o `keyHash` de todas elas**.

---

## 5. Migração manual via CLI

O script `src/scripts/migrateApiKeys.js` permite inspecionar ou executar a migração manualmente (carregando `.env`):

```bash
# Pré-visualizar contas sem chave ativa no key.bin (não altera nada)
npm run migrate:keys -- --dry-run

# Atalho equivalente
npm run migrate:keys -- -n

# Executar a migração e exibir novas chaves uma única vez
npm run migrate:keys

# Pular a conta system_admin gerenciada por MARKET_ADMIN_TOKEN
npm run migrate:keys -- --skip-system-admin
```

### Saída do `--dry-run`
```json
{
  "dryRun": true,
  "totalAccounts": 3,
  "alreadyRegisteredCount": 1,
  "missingCount": 2,
  "migratedCount": 0,
  "failedCount": 0,
  "skipped": [],
  "failed": [],
  "pending": [
    {
      "accountId": "...",
      "username": "conta_antiga",
      "isAdmin": false,
      "isSystemAdmin": false
    }
  ]
}
```

---

## 6. Comportamento em cluster (`master` e `node`)

| Papel | Roda migração automática? | Recebe `key.bin` pela sincronização? |
| --- | --- | --- |
| `standalone` | Sim | Não aplicável |
| `master` | Sim | Fonte principal |
| `node` | **Não** | **Não** (sincroniza apenas os JSONs modulares, incluindo `accounts.json`) |

Por isso, **todos os servidores do cluster devem compartilhar o mesmo `KEY_STORE_SECRET` e a mesma cópia do `data/key.bin`**.

---

## 7. Cenários de recuperação de desastre

### Cenário A — Um servidor perdeu o `key.bin`, mas outro servidor ainda tem
1. **Não inicie** o servidor que perdeu o arquivo (se for `standalone` ou `master`).
2. Copie o `data/key.bin` de um servidor que ainda tenha o arquivo (com o mesmo `KEY_STORE_SECRET`).
3. Inicie o servidor normalmente. Todas as chaves antigas continuam válidas.

### Cenário B — Nenhum servidor tem mais o `key.bin` (perda total)
1. Suba **apenas um** servidor principal (`master` ou `standalone` de referência).
   - Ele criará um novo `data/key.bin`, gerará novas chaves para as contas de `data/accounts.json`, atualizará o `keyHash` e exibirá as novas chaves uma vez no console.
2. Copie o novo `data/key.bin` gerado para todos os outros servidores (e o `data/accounts.json`, se não estiver em cluster com sincronização).
3. Suba os demais servidores.

> Se vários servidores `standalone` subirem independentemente sem `key.bin`, cada um gerará **chaves aleatórias diferentes** para as mesmas contas.

---

## 8. Arquivos relacionados

- `src/services/apiKeyService.js` — geração, formatação `Bearer <key>`, registro, rotação e rollback no `apiKeyStore`.
- `src/services/apiKeyMigrationService.js` — detecção de contas sem chave ativa e migração idempotente.
- `src/scripts/migrateApiKeys.js` — interface CLI (`npm run migrate:keys`).
- `src/services/authenticationService.js` — `hashApiKey` (SHA-256) e comparação em tempo constante.
- `src/routes/routeMiddleware.js` — extração de `Authorization` e middlewares `requireApiAccount` / `requireAdministrator`.
- `server.js` — execução automática da migração no startup (exceto em modo `node`).
- `test/apiKeyMigration.test.js` — testes de `dry-run`, migração, idempotência e rollback.
- `test/accountKeyStore.test.js` — testes de criação, rotação e `ensureAdministrator`.
