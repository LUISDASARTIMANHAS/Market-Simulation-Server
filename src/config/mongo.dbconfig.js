// modules\dbconfig.js
const { createRepository } = require("npm-package-nodejs-utils-lda");
const DATABASE = "market-simulation-server";

/**
 * Cria um repository MongoDB.
 *
 * @param {Object} options Configurações do repository.
 * @param {string} options.database Nome do banco.
 * @param {string} options.collection Nome da collection.
 *
 * @returns {Object}
 */
// function createRepository({ database, collection })


module.exports = {
  account: createRepository({
    database: DATABASE,
    collection: "account",
  }),

  asset: createRepository({
    database: DATABASE,
    collection: "asset",
  }),

  category: createRepository({
    database: DATABASE,
    collection: "category",
  }),

  marketEvent: createRepository({
    database: DATABASE,
    collection: "marketEvent",
  }),

  marketHistory: createRepository({
    database: DATABASE,
    collection: "marketHistory",
  }),

  marketState: createRepository({
    database: DATABASE,
    collection: "marketState",
  }),

  order: createRepository({
    database: DATABASE,
    collection: "order",
  }),

  portifolio: createRepository({
    database: DATABASE,
    collection: "portifolio",
  }),

  positions: createRepository({
    database: DATABASE,
    collection: "positions",
  }),

  trade: createRepository({
    database: DATABASE,
    collection: "trade",
  }),

  logs: createRepository({
    database: DATABASE,
    collection: "logs",
  }),

  settings: createRepository({
    database: DATABASE,
    collection: "settings",
  }),
};
