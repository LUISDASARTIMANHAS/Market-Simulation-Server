# Catálogo de Tickers e Classificação (B3 e EUA)

Este documento descreve a estrutura do catálogo multiativos, as convenções de códigos de tickers suportadas e os filtros disponíveis na API.

---

## 1. Preservação do ticker legado `SIM`

O ticker **`SIM`** (`Ativo Simulado`) é mantido como referência histórica e operacional do simulador:
- Não é sobrescrito pelo `seedDefaultAssets()`.
- Continua usando `MarketSimulator` e preservando preço, histórico, portfólio e compatibilidade com clientes existentes.

---

## 2. Convenções de classificação (`src/utils/tickerClassifier.js`)

As funções `classifyTicker(symbol, options)` e `inferTickerMetadata(assetData)` identificam automaticamente metadados de mercado e classe de instrumento com base no código do ticker:

| Convenção | Padrão | `market` | `instrumentClass` | `quoteCurrency` | Exemplos |
| --- | --- | --- | --- | --- | --- |
| Legado | `SIM` | `SIMULATED` | `SIMULATED` | `USD` | `SIM` |
| B3 Ação Ordinária (ON) | 4 caracteres + `3` | `B3` | `ON` | `BRL` | `VALE3`, `WEGE3`, `B3SA3` |
| B3 Ação Preferencial (PN) | 4 caracteres + `4` (ou `5–8`) | `B3` | `PN` | `BRL` | `PETR4`, `ITUB4`, `USIM5` |
| B3 Unit | 4 caracteres + `11` (`assetType: 'unit'`) | `B3` | `UNIT` | `BRL` | `SANB11` |
| B3 FII | 4 caracteres + `11` (`assetType: 'fii'`) | `B3` | `FII` | `BRL` | `HGLG11`, `KNRI11` |
| B3 ETF | 4 caracteres + `11` (`assetType: 'etf'`) | `B3` | `ETF` | `BRL` | `BOVA11`, `IVVB11` |
| B3 BDR | 4 caracteres + `32–39` (comum `34`) | `B3` | `BDR` | `BRL` | `AAPL34`, `MSFT34`, `ROXO34` |
| B3 Fracionário | Ticker B3 + `F` | `B3` | `FRACTIONAL` | `BRL` | `VALE3F` (`underlyingAsset: 'VALE3'`) |
| B3 Opção de Compra (Call) | Raiz (4 letras) + `A–L` + strike | `B3` | `OPTION_CALL` | `BRL` | `PETRA45` (mês `1` / Janeiro, strike `45`) |
| B3 Opção de Venda (Put) | Raiz (4 letras) + `M–X` + strike | `B3` | `OPTION_PUT` | `BRL` | `VALEM60` (mês `1` / Janeiro, strike `60`) |
| EUA (NYSE / Nasdaq) | Apenas letras (1–5) + sufixo opcional após `.` | `US` / `NYSE` / `NASDAQ` | `US_STOCK` | `USD` | `AAPL`, `TSLA`, `NU`, `BRK.B` |

---

## 3. Tickers padrão (`src/config/defaultTickers.js`)

Na inicialização do servidor (`server.js`), `marketRepository.seedDefaultAssets()` garante que os tickers abaixo existam em `data/assets.json` **sem sobrescrever** nenhum ativo já cadastrado (todos marcados como `dataSource: 'simulated'`):

- **Referência:** `SIM`
- **B3 ON (final 3):** `VALE3`, `WEGE3`, `B3SA3`
- **B3 PN (final 4):** `PETR4`, `ITUB4`
- **B3 Unit (final 11):** `SANB11`
- **B3 FIIs (final 11):** `HGLG11`, `KNRI11`
- **B3 ETFs (final 11, categoria `etfs`):** `BOVA11`, `IVVB11`
- **B3 BDRs (final 34):** `AAPL34`, `MSFT34`, `ROXO34`
- **B3 Fracionário (final F):** `VALE3F`
- **B3 Opção Call:** `PETRA45`
- **EUA (NYSE / Nasdaq):** `AAPL`, `TSLA`, `NU`

---

## 4. Simulação independente por ticker

Em `src/services/priceProviders.js`, o `SimulatedPriceProvider` usa:
- `context.asset.referencePrice` (com fallback para o primeiro preço do histórico / preço atual) como âncora de reversão à média.
- `context.asset.volatility` (com fallback para `0.012`) como volatilidade de cada tick.

Isso evita que ativos com escalas muito diferentes (ex.: `PETRA45` em ~R$ 1,85 e `TSLA` em ~US$ 342,10) sejam puxados para o valor fixo `100`.

---

## 5. Filtros na API (`GET /api/market/tickers`)

O endpoint `GET /api/market/tickers` aceita os seguintes parâmetros de query opcionais (combináveis):

- `category`: slug da categoria (ex.: `stocks`, `etfs`, `crypto`)
- `status`: status operacional (ex.: `active`, `paused`, `inactive`)
- `market`: mercado (ex.: `B3`, `NYSE`, `NASDAQ`, `US`, `SIMULATED`)
- `instrumentClass`: classe (ex.: `ON`, `PN`, `UNIT`, `FII`, `ETF`, `BDR`, `FRACTIONAL`, `OPTION_CALL`, `OPTION_PUT`, `US_STOCK`)
- `search`: busca textual em `symbol`, `name`, `description`, `instrumentClass` e `market`

Exemplos:
```bash
# Apenas BDRs da B3
curl "http://localhost:3001/api/market/tickers?market=B3&instrumentClass=BDR"

# Apenas ações da NYSE
curl "http://localhost:3001/api/market/tickers?market=NYSE"

# Apenas ETFs
curl "http://localhost:3001/api/market/tickers?category=etfs"
```

---

## 6. Testes relacionados

- `test/tickerClassifierAndCatalog.test.js` — classificação B3/EUA, integridade de `DEFAULT_TICKERS`, idempotência de `seedDefaultAssets`, ancoragem de `SimulatedPriceProvider` e filtros HTTP.
- `test/multiAssetCatalog.test.js` — persistência de categorias e tickers no repositório.
- `test/multiAssetTrading.test.js` — operações independentes com múltiplos tickers.
