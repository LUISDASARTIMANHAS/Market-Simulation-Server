export class history {
  constructor({
    assetId = "",
    sequence = 0,
    price = 0,
    updatedAt = new Date(),
  } = {}) {
    this.assetId = assetId;
    this.sequence = sequence;
    this.price = price;
    this.updatedAt = updatedAt;
  }
}

// {
//     "assetId": "SIM",
//     "sequence": 8264,
//     "price": 93.55,
//     "updatedAt": "2026-11-20T12:46:06.049Z"
//   },