export class order {
  constructor({
    orderId = "",
    accountId = "",
    assetId = "",
    side = "",
    quantity = 0,
    price = 0,
    limitPrice = null,
    total = 0,
    impactPercent = 0,
    status = "FILLED",
    createdAt = new Date(),
    updatedAt = new Date(),
  } = {}) {
    this.orderId = orderId;
    this.accountId = accountId;
    this.assetId = assetId;
    this.side = side;
    this.quantity = quantity;
    this.price = price;
    this.limitPrice = limitPrice;
    this.total = total;
    this.impactPercent = impactPercent;
    this.status = status;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }
}

// {
//     "orderId": "e0d371c4-14a4-4d2e-8431-d344a5e4cd67",
//     "accountId": "c1ff0cd6-85a1-4fbb-a503-9a990f028e1d",
//     "assetId": "SIM",
//     "side": "SELL",
//     "quantity": 11.71726944,
//     "price": 94.38,
//     "limitPrice": null,
//     "total": 1105.88,
//     "impactPercent": -2,
//     "status": "FILLED",
//     "createdAt": "2026-11-20T12:35:52.853Z",
//     "updatedAt": "2026-11-20T12:35:52.853Z"
//   },