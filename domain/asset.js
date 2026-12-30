export class asset {
  constructor() {
    this.assetId = "";
    this.symbol = "";
    this.name = "";
    this.description = "";
    this.categorySlug = "";
    this.assetType = "";
    this.quoteCurrency = "";
    this.dataSource = "";
    this.operationalStatus = "";
    this.currentPrice = 0;
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.ativo = true;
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