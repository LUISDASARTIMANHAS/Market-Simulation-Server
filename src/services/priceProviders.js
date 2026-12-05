import { roundMoney } from '../utils/money.js';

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
    const previous = context.history.at(-1) || {
      sequence: 0,
      price: context.currentPrice,
      updatedAt: new Date().toISOString(),
    };
    const sequence = previous.sequence + 1;
    const drift = (Math.random() - 0.5) * 0.012;
    const meanReversion = (100 - previous.price) * 0.01;
    const price = roundMoney(Math.max(0.01, previous.price * (1 + drift) + meanReversion));
    return {
      tick: {
        assetId: context.assetId,
        sequence,
        price,
        updatedAt: new Date().toISOString(),
      },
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
