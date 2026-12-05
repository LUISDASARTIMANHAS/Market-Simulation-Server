import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { MarketRepository } from '../src/data/marketRepository.js';

test('catálogo persiste categorias únicas e tickers com metadados', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'market-catalog-'));
  t.after(async () => rm(tempDir, { recursive: true, force: true }));

  const repository = new MarketRepository(tempDir);
  const categories = await repository.getCategories();
  assert.equal(categories.length, 11);
  assert.ok(categories.every((category) => category.categoryId && category.slug));

  await assert.rejects(
    () => repository.upsertCategory({
      name: 'Cripto alternativo',
      slug: 'crypto',
    }),
    /Já existe/
  );

  const ticker = await repository.upsertAsset({
    assetId: 'SIM',
    symbol: 'SIM',
    name: 'Ativo Simulado',
    description: 'Ativo fictício',
    categorySlug: 'stocks',
    assetType: 'simulated',
    quoteCurrency: 'USD',
    dataSource: 'simulated',
    operationalStatus: 'active',
    currentPrice: 100,
  });
  assert.equal(ticker.categorySlug, 'stocks');
  assert.equal(ticker.operationalStatus, 'active');

  await assert.rejects(
    () => repository.upsertAsset({
      assetId: 'SIM-2',
      symbol: 'SIM',
      name: 'Duplicado',
      dataSource: 'simulated',
      currentPrice: 100,
    }),
    /Já existe/
  );
});
