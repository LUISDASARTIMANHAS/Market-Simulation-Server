export class asset {
  constructor({
    assetId = "",
    symbol = "",
    name = "",
    description = "",
    categorySlug = "",
    assetType = "",
    providerType = undefined,
    market = "",
    instrumentClass = "",
    quoteCurrency = "",
    referencePrice = 0,
    volatility = undefined,
    underlyingAsset = undefined,
    optionDetails = undefined,
    dataSource = "",
    operationalStatus = "",
    currentPrice = 0,
    createdAt = new Date(),
    updatedAt = new Date(),
    ativo = true,
  } = {}) {
    this.assetId = assetId;
    this.symbol = symbol;
    this.name = name;
    this.description = description;
    this.categorySlug = categorySlug;
    this.assetType = assetType;
    this.providerType = providerType;
    this.market = market;
    this.instrumentClass = instrumentClass;
    this.quoteCurrency = quoteCurrency;
    this.referencePrice = referencePrice;
    this.volatility = volatility;
    this.underlyingAsset = underlyingAsset;
    this.optionDetails = optionDetails;
    this.dataSource = dataSource;
    this.operationalStatus = operationalStatus;
    this.currentPrice = currentPrice;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.ativo = ativo;
  }
}

//   {
//     "assetId": "SIM",
//     "symbol": "SIM",
//     "name": "Ativo Simulado",
//     "description": "Ativo fictício operacional usado pelo simulador de mercado.",
//     "categorySlug": "stocks",
//     "assetType": "simulated",
//     "quoteCurrency": "USD",
//     "dataSource": "simulated",
//     "operationalStatus": "active",
//     "currentPrice": 15.33,
//     "createdAt": "2026-12-26T02:03:58.569Z",
//     "updatedAt": "2026-12-26T02:03:58.569Z"
//   }