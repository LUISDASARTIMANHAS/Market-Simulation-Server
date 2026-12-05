import { marketSimulator } from './marketSimulator.js';
import { MultiTickerManager } from './multiTickerManager.js';

export const multiTickerManager = new MultiTickerManager({
  simulator: marketSimulator,
  externalProviders: new Map(),
});
