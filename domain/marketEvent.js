export class event {
  constructor({
    eventId = "",
    assetId = "",
    category = "",
    title = "",
    description = "",
    impactPercent = 0,
    occurredAt = new Date(),
  } = {}) {
    this.eventId = eventId;
    this.assetId = assetId;
    this.category = category;
    this.title = title;
    this.description = description;
    this.impactPercent = impactPercent;
    this.occurredAt = occurredAt;
  }
}

    // {
//     "eventId": "03c9e5e4-9f52-456a-ad4d-9a0fc96b5915",
//     "assetId": "SIM",
//     "category": "Juros",
//     "title": "Alta inesperada de juros",
//     "description": "Juros maiores pressionam os ativos de risco.",
//     "impactPercent": 10.5529,
//     "occurredAt": "2026-12-26T02:02:24.749Z"
//   },