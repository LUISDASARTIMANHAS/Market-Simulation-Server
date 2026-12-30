export class order {
    constructor() {
        this.orderId = "";
        this.accountId = "";
        this.assetId = "";
        this.side = "";
        this.quantity = 0;
        this.price = 0;
        this.limitPrice = null;
        this.total = 0;
        this.impactPercent = 0;
        this.status = "FILLED";
        this.createdAt = new Date();
        this.updatedAt = new Date();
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