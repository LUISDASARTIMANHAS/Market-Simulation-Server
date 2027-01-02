export class portifolio {
  constructor({
    accountId = "",
    assetId = "",
    quantity = 0,
    averagePrice = 0,
    positions = [],
    realizedProfit = 0,
    createdAt = new Date(),
    updatedAt = new Date(),
    ativo = true,
  } = {}) {
    this.accountId = accountId;
    this.assetId = assetId;
    this.quantity = quantity;
    this.averagePrice = averagePrice;
    this.positions = positions;
    this.realizedProfit = realizedProfit;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.ativo = ativo;
  }
}

//   {
//     "accountId": "",
//     "assetId": "SIM",
//     "quantity": 7.51629174,
//     "averagePrice": 55.62,
//     "positions": [
//       {
//         "positionId": "pos-id-init",
//         "orderId": "init-id",
//         "buyPrice": 55.62,
//         "quantity": 7.51629174,
//         "initialQuantity": 7.51629174,
//         "totalCost": 418.06,
//         "createdAt": "2026-10-08T12:32:57.987Z"
//       }
//     ],
//     "realizedProfit": 0,
//     "updatedAt": "2026-10-08T12:32:57.987Z"
//   },