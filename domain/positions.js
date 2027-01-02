export class position {
  constructor({
    positionId = "",
    orderId = "",
    buyPrice = 0,
    quantity = 0,
    initialQuantity = 0,
    totalCost = 0,
    createdAt = new Date(),
  } = {}) {
    this.positionId = positionId;
    this.orderId = orderId;
    this.buyPrice = buyPrice;
    this.quantity = quantity;
    this.initialQuantity = initialQuantity;
    this.totalCost = totalCost;
    this.createdAt = createdAt;
  }
}

// {
//         "positionId": "pos-id-init",
//         "orderId": "init-id",
//         "buyPrice": 55.62,
//         "quantity": 7.51629174,
//         "initialQuantity": 7.51629174,
//         "totalCost": 418.06,
//         "createdAt": "2026-10-08T12:32:57.987Z"
//       }
