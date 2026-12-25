const OPTION_MONTH_BY_CALL = Object.freeze({
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6,
  G: 7, H: 8, I: 9, J: 10, K: 11, L: 12,
});

const OPTION_MONTH_BY_PUT = Object.freeze({
  M: 1, N: 2, O: 3, P: 4, Q: 5, R: 6,
  S: 7, T: 8, U: 9, V: 10, W: 11, X: 12,
});

const MONTH_NAMES = Object.freeze([
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]);

/**
 * Classifica um código de ticker segundo convenções da B3 e dos EUA (NYSE / Nasdaq).
 * @param {string} rawSymbol
 * @param {{ assetType?: string, market?: string }} [options]
 * @returns {object}
 */
export function classifyTicker(rawSymbol, options = {}) {
  const symbol = String(rawSymbol || '').trim().toUpperCase();
  if (!symbol) {
    return {
      symbol: '',
      market: 'UNKNOWN',
      instrumentClass: 'UNKNOWN',
      categorySlug: 'stocks',
      quoteCurrency: 'USD',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  if (symbol === 'SIM') {
    return {
      symbol: 'SIM',
      market: 'SIMULATED',
      instrumentClass: 'SIMULATED',
      categorySlug: 'stocks',
      quoteCurrency: 'USD',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  // B3 Opções: raiz (4 letras) + letra mês/tipo (A-L compra, M-X venda) + números do strike
  const optionMatch = symbol.match(/^([A-Z]{4})([A-X])(\d{1,4})$/);
  if (optionMatch) {
    const [, root, letter, strikeStr] = optionMatch;
    const isCall = Object.hasOwn(OPTION_MONTH_BY_CALL, letter);
    const expirationMonth = isCall ? OPTION_MONTH_BY_CALL[letter] : OPTION_MONTH_BY_PUT[letter];
    return {
      symbol,
      market: 'B3',
      instrumentClass: isCall ? 'OPTION_CALL' : 'OPTION_PUT',
      categorySlug: 'stocks',
      quoteCurrency: 'BRL',
      underlyingAsset: root,
      optionDetails: {
        type: isCall ? 'CALL' : 'PUT',
        root,
        expirationLetter: letter,
        expirationMonth,
        expirationMonthName: MONTH_NAMES[expirationMonth - 1],
        strike: Number(strikeStr),
      },
    };
  }

  // B3 Mercado fracionário: ex. VALE3F, PETR4F, BOVA11F
  const fractionalMatch = symbol.match(/^([A-Z0-9]{4}(?:3|4|5|6|7|8|11))F$/);
  if (fractionalMatch) {
    return {
      symbol,
      market: 'B3',
      instrumentClass: 'FRACTIONAL',
      categorySlug: 'stocks',
      quoteCurrency: 'BRL',
      underlyingAsset: fractionalMatch[1],
      optionDetails: null,
    };
  }

  // B3 BDRs: final 32-39 (comum 34), ex. AAPL34, MSFT34, ROXO34
  if (/^[A-Z0-9]{4}(3[2-9])$/.test(symbol)) {
    return {
      symbol,
      market: 'B3',
      instrumentClass: 'BDR',
      categorySlug: 'stocks',
      quoteCurrency: 'BRL',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  // B3 Units / FIIs / ETFs: final 11, ex. SANB11, HGLG11, KNRI11, BOVA11, IVVB11
  if (/^[A-Z0-9]{4}11$/.test(symbol)) {
    const hintedType = String(options.assetType || '').trim().toLowerCase();
    let instrumentClass = 'UNIT';
    let categorySlug = 'stocks';
    if (hintedType === 'fii') {
      instrumentClass = 'FII';
      categorySlug = 'stocks';
    } else if (hintedType === 'etf') {
      instrumentClass = 'ETF';
      categorySlug = 'etfs';
    } else if (hintedType === 'unit') {
      instrumentClass = 'UNIT';
      categorySlug = 'stocks';
    }
    return {
      symbol,
      market: 'B3',
      instrumentClass,
      categorySlug,
      quoteCurrency: 'BRL',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  // B3 Ação preferencial (PN): final 4 (e 5-8 em classes específicas)
  if (/^[A-Z0-9]{4}[4-8]$/.test(symbol)) {
    return {
      symbol,
      market: 'B3',
      instrumentClass: 'PN',
      categorySlug: 'stocks',
      quoteCurrency: 'BRL',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  // B3 Ação ordinária (ON): final 3
  if (/^[A-Z0-9]{4}3$/.test(symbol)) {
    return {
      symbol,
      market: 'B3',
      instrumentClass: 'ON',
      categorySlug: 'stocks',
      quoteCurrency: 'BRL',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  // EUA (NYSE / Nasdaq): apenas letras (1-5) com sufixo opcional após ponto (ex: AAPL, TSLA, NU, BRK.B)
  if (/^[A-Z]{1,5}(?:\.[A-Z]{1,2})?$/.test(symbol)) {
    const market = options.market === 'NYSE' || options.market === 'NASDAQ' ? options.market : 'US';
    return {
      symbol,
      market,
      instrumentClass: 'US_STOCK',
      categorySlug: 'stocks',
      quoteCurrency: 'USD',
      underlyingAsset: null,
      optionDetails: null,
    };
  }

  return {
    symbol,
    market: options.market || 'UNKNOWN',
    instrumentClass: 'CUSTOM',
    categorySlug: 'stocks',
    quoteCurrency: 'USD',
    underlyingAsset: null,
    optionDetails: null,
  };
}

/**
 * Infere metadados complementares de ticker sem sobrescrever valores explicitamente informados.
 * @param {object} assetData
 * @returns {object}
 */
export function inferTickerMetadata(assetData = {}) {
  const classified = classifyTicker(assetData.symbol || assetData.assetId, {
    assetType: assetData.assetType,
    market: assetData.market,
  });
  return {
    market: assetData.market || classified.market,
    instrumentClass: assetData.instrumentClass || classified.instrumentClass,
    categorySlug: assetData.categorySlug || classified.categorySlug,
    quoteCurrency: assetData.quoteCurrency || classified.quoteCurrency,
    underlyingAsset: assetData.underlyingAsset ?? classified.underlyingAsset ?? null,
    optionDetails: assetData.optionDetails ?? classified.optionDetails ?? null,
  };
}
