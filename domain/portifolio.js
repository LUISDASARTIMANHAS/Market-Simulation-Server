export class portifolio {
  constructor() {
    this.accountId = "";
    this.assetId = "";
    this.quantity = 0;
    this.averagePrice = 0;
    this.positions = [
    ];
    this.realizedProfit = 0;
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.ativo = true;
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