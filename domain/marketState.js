import { event as MarketEvent } from "./marketEvent.js";

export class marketState {
  constructor({
    assetId = "",
    currentPrice = 0,
    sequence = 0,
    totalVolume = 0,
    buyVolume = 0,
    sellVolume = 0,
    latestMarketEvent = null,
    nextMarketEventAt = null,
    syncRevision = 0,
    updatedAt = new Date(),
  } = {}) {
    this.assetId = assetId;
    this.currentPrice = currentPrice;
    this.sequence = sequence;
    this.totalVolume = totalVolume;
    this.buyVolume = buyVolume;
    this.sellVolume = sellVolume;
    this.latestMarketEvent = latestMarketEvent instanceof MarketEvent
      ? latestMarketEvent
      : latestMarketEvent &&
          typeof latestMarketEvent === "object" &&
          !Array.isArray(latestMarketEvent)
        ? new MarketEvent(latestMarketEvent)
        : null;
    this.nextMarketEventAt = nextMarketEventAt;
    this.syncRevision = syncRevision;
    this.updatedAt = updatedAt;
  }
}
