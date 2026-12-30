export class trade {
  constructor() {
    this.tradeId = "";
    this.orderId = "";
    this.accountId = "";
    this.username = "";
    this.assetId = "";
    this.side = "";
    this.quantity = 0;
    this.price = 0;
    this.total = 0;
    this.impactPercent = 0;
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.ativo = true;
  }
}

// {
//     "tradeId": "id",
//     "orderId": "id",
//     "accountId": "id",
//     "username": "",
//     "assetId": "SIM",
//     "side": "SELL",
//     "quantity": 11.71726944,
//     "price": 94.38,
//     "total": 1105.88,
//     "impactPercent": -2,
//     "createdAt": "2026-11-20T12:35:52.853Z"
//   },