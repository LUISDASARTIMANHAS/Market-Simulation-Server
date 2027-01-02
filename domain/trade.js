export class trade {
  constructor({
    tradeId = "",
    orderId = "",
    accountId = "",
    username = "",
    assetId = "",
    side = "",
    quantity = 0,
    price = 0,
    total = 0,
    impactPercent = 0,
    createdAt = new Date(),
    updatedAt = new Date(),
    ativo = true,
  } = {}) {
    this.tradeId = tradeId;
    this.orderId = orderId;
    this.accountId = accountId;
    this.username = username;
    this.assetId = assetId;
    this.side = side;
    this.quantity = quantity;
    this.price = price;
    this.total = total;
    this.impactPercent = impactPercent;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.ativo = ativo;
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