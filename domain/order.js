export class order {
  constructor({
    id = undefined,
    orderId = "",
    accountId = "",
    assetId = "",
    side = "",
    type = undefined,
    quantity = 0,
    amount = undefined,
    price = 0,
    requestedPrice = undefined,
    executionPrice = undefined,
    limitPrice = null,
    total = 0,
    impactPercent = 0,
    status = "FILLED",
    timestamp = undefined,
    executedAt = undefined,
    commission = undefined,
    clientOrderId = undefined,
    realizedProfit = undefined,
    positionId = undefined,
    buyPrice = undefined,
    realizedProfitPercent = undefined,
    username = undefined,
    createdAt = new Date(),
    updatedAt = new Date(),
  } = {}) {
    this.id = id;
    this.orderId = orderId;
    this.accountId = accountId;
    this.assetId = assetId;
    this.side = side;
    this.type = type;
    this.quantity = quantity;
    this.amount = amount;
    this.price = price;
    this.requestedPrice = requestedPrice;
    this.executionPrice = executionPrice;
    this.limitPrice = limitPrice;
    this.total = total;
    this.impactPercent = impactPercent;
    this.status = status;
    this.timestamp = timestamp;
    this.executedAt = executedAt;
    this.commission = commission;
    this.clientOrderId = clientOrderId;
    this.realizedProfit = realizedProfit;
    this.positionId = positionId;
    this.buyPrice = buyPrice;
    this.realizedProfitPercent = realizedProfitPercent;
    this.username = username;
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