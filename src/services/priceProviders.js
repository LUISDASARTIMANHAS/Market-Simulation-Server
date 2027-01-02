import { roundMoney } from '../utils/money.js';
import { history as MarketHistory } from '../../domain/marketHistory.js';

export const PRICE_PROVIDER_TYPES = Object.freeze({
  SIMULATED: 'SIMULATED',
  EXTERNAL: 'EXTERNAL',
  UNAVAILABLE: 'UNAVAILABLE',
});

export class PriceProvider {
  getType() {
    throw new Error('PriceProvider.getType() deve ser implementado.');
  }

  async update(context) {
    throw new Error('PriceProvider.update() deve ser implementado.');
  }
}

export class SimulatedPriceProvider extends PriceProvider {
  constructor({ intervalMs = 2000 } = {}) {
    super();
    this.intervalMs = intervalMs;
  }

  getType() {
    return PRICE_PROVIDER_TYPES.SIMULATED;
  }

  async update(context) {
    const previous = context.history.at(-1) || new MarketHistory({
      assetId: context.assetId,
      sequence: 0,
      price: context.currentPrice ?? context.asset?.currentPrice ?? 100,
      updatedAt: new Date().toISOString(),
    });
    const sequence = previous.sequence + 1;
    const rawAnchor = context.asset?.referencePrice ?? context.history?.[0]?.price ?? previous.price;
    const anchorPrice = Number.isFinite(rawAnchor) && rawAnchor > 0 ? rawAnchor : 100;
    const rawVolatility = context.asset?.volatility;
    const volatility = Number.isFinite(rawVolatility) && rawVolatility > 0 ? rawVolatility : 0.012;
    const drift = (Math.random() - 0.5) * volatility;
    const meanReversion = (anchorPrice - previous.price) * 0.01;
    const price = roundMoney(Math.max(0.01, previous.price * (1 + drift) + meanReversion));
    return {
      tick: new MarketHistory({
        assetId: context.assetId,
        sequence,
        price,
        updatedAt: new Date().toISOString(),
      }),
      event: null,
    };
  }
}

export class UnavailablePriceProvider extends PriceProvider {
  getType() {
    return PRICE_PROVIDER_TYPES.UNAVAILABLE;
  }

  async update() {
    throw new Error('Nenhum provedor de preços operacional está configurado.');
  }
}

export class ExternalPriceProvider extends PriceProvider {
  constructor(provider) {
    super();
    if (!provider || typeof provider.update !== 'function') {
      throw new Error('Provedor externo inválido.');
    }
    this.provider = provider;
  }

  getType() {
    return PRICE_PROVIDER_TYPES.EXTERNAL;
  }

  async update(context) {
    return this.provider.update(context);
  }
}
