import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import express from 'express';
import { classifyTicker, inferTickerMetadata } from '../src/utils/tickerClassifier.js';
import { DEFAULT_TICKERS } from '../src/config/defaultTickers.js';
import { MarketRepository } from '../src/data/marketRepository.js';
import { SimulatedPriceProvider } from '../src/services/priceProviders.js';
import marketRoutes from '../src/routes/market.routes.js';

test('classifyTicker reconhece convenções da B3 e EUA', () => {
  assert.equal(classifyTicker('SIM').market, 'SIMULATED');
  assert.equal(classifyTicker('SIM').instrumentClass, 'SIMULATED');

  // ON (final 3)
  for (const sym of ['VALE3', 'WEGE3', 'B3SA3']) {
    const info = classifyTicker(sym);
    assert.equal(info.market, 'B3');
    assert.equal(info.instrumentClass, 'ON');
    assert.equal(info.quoteCurrency, 'BRL');
  }

  // PN (final 4 e 5-8)
  for (const sym of ['PETR4', 'ITUB4', 'USIM5']) {
    const info = classifyTicker(sym);
    assert.equal(info.market, 'B3');
    assert.equal(info.instrumentClass, 'PN');
  }

  // Final 11 (Unit, FII, ETF)
  assert.equal(classifyTicker('SANB11', { assetType: 'unit' }).instrumentClass, 'UNIT');
  assert.equal(classifyTicker('HGLG11', { assetType: 'fii' }).instrumentClass, 'FII');
  assert.equal(classifyTicker('KNRI11', { assetType: 'fii' }).instrumentClass, 'FII');
  const bova = classifyTicker('BOVA11', { assetType: 'etf' });
  assert.equal(bova.instrumentClass, 'ETF');
  assert.equal(bova.categorySlug, 'etfs');

  // BDRs (final 32-39)
  for (const sym of ['AAPL34', 'MSFT34', 'ROXO34', 'GOGL35']) {
    const info = classifyTicker(sym);
    assert.equal(info.market, 'B3');
    assert.equal(info.instrumentClass, 'BDR');
  }

  // Mercado fracionário (final F)
  const frac = classifyTicker('VALE3F');
  assert.equal(frac.market, 'B3');
  assert.equal(frac.instrumentClass, 'FRACTIONAL');
  assert.equal(frac.underlyingAsset, 'VALE3');

  // Opções (call A-L, put M-X)
  const callOpt = classifyTicker('PETRA45');
  assert.equal(callOpt.market, 'B3');
  assert.equal(callOpt.instrumentClass, 'OPTION_CALL');
  assert.equal(callOpt.optionDetails.type, 'CALL');
  assert.equal(callOpt.optionDetails.expirationMonth, 1);
  assert.equal(callOpt.optionDetails.strike, 45);

  const putOpt = classifyTicker('VALEM60');
  assert.equal(putOpt.market, 'B3');
  assert.equal(putOpt.instrumentClass, 'OPTION_PUT');
  assert.equal(putOpt.optionDetails.type, 'PUT');
  assert.equal(putOpt.optionDetails.expirationMonth, 1);
  assert.equal(putOpt.optionDetails.strike, 60);

  // EUA (NYSE / Nasdaq)
  for (const sym of ['AAPL', 'TSLA', 'NU', 'BRK.B']) {
    const info = classifyTicker(sym);
    assert.equal(info.market, 'US');
    assert.equal(info.instrumentClass, 'US_STOCK');
    assert.equal(info.quoteCurrency, 'USD');
  }
});

test('DEFAULT_TICKERS possui todos os símbolos esperados sem duplicidades', () => {
  const ids = DEFAULT_TICKERS.map((t) => t.assetId);
  assert.equal(new Set(ids).size, ids.length);
  for (const expected of [
    'SIM', 'VALE3', 'WEGE3', 'B3SA3', 'PETR4', 'ITUB4',
    'SANB11', 'HGLG11', 'KNRI11', 'BOVA11', 'IVVB11',
    'AAPL34', 'MSFT34', 'ROXO34', 'VALE3F', 'PETRA45',
    'AAPL', 'TSLA', 'NU',
  ]) {
    assert.ok(ids.includes(expected), `Ticker ausente: ${expected}`);
  }
});

test('seedDefaultAssets preserva SIM existente e é idempotente', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-seed-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));

  const repository = new MarketRepository(tempDir);
  await repository.upsertAsset({
    assetId: 'SIM',
    symbol: 'SIM',
    name: 'Ativo Simulado',
    currentPrice: 93.55,
    updatedAt: '2026-11-20T12:46:06.049Z',
  });

  const first = await repository.seedDefaultAssets();
  assert.equal(first.added.length, DEFAULT_TICKERS.length - 1);
  assert.equal(first.total, DEFAULT_TICKERS.length);

  const sim = await repository.getAsset('SIM');
  assert.equal(sim.currentPrice, 93.55);

  const second = await repository.seedDefaultAssets();
  assert.equal(second.added.length, 0);
  assert.equal(second.total, DEFAULT_TICKERS.length);

  // upsertAsset deve enriquecer metadados automaticamente
  const inferred = inferTickerMetadata({ symbol: 'ITSA4' });
  assert.equal(inferred.market, 'B3');
  assert.equal(inferred.instrumentClass, 'PN');
});

test('SimulatedPriceProvider ancora reversão à média no referencePrice do ticker', async () => {
  const provider = new SimulatedPriceProvider();
  const optionTick = await provider.update({
    assetId: 'PETRA45',
    asset: { referencePrice: 1.85, currentPrice: 1.85, volatility: 0.02 },
    history: [{ sequence: 0, price: 1.85, updatedAt: new Date().toISOString() }],
  });
  assert.ok(optionTick.tick.price > 1.5 && optionTick.tick.price < 2.2, `Preço fora da faixa esperada: ${optionTick.tick.price}`);

  const usTick = await provider.update({
    assetId: 'TSLA',
    asset: { referencePrice: 342.1, currentPrice: 342.1, volatility: 0.02 },
    history: [{ sequence: 0, price: 342.1, updatedAt: new Date().toISOString() }],
  });
  assert.ok(usTick.tick.price > 330 && usTick.tick.price < 355, `Preço fora da faixa esperada: ${usTick.tick.price}`);
});

test('GET /api/market/tickers filtra por market e instrumentClass', async () => {
  const app = express();
  app.use('/api/market', marketRoutes);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;
  try {
    const bdrRes = await fetch(`http://127.0.0.1:${port}/api/market/tickers?market=B3&instrumentClass=BDR`);
    assert.equal(bdrRes.status, 200);
    const bdrJson = await bdrRes.json();
    assert.ok(bdrJson.success);
    assert.deepEqual(
      bdrJson.data.map((item) => item.symbol).sort(),
      ['AAPL34', 'MSFT34', 'ROXO34'],
    );

    const nyseRes = await fetch(`http://127.0.0.1:${port}/api/market/tickers?market=NYSE`);
    const nyseJson = await nyseRes.json();
    assert.deepEqual(nyseJson.data.map((item) => item.symbol), ['NU']);
  } finally {
    server.close();
  }
});
