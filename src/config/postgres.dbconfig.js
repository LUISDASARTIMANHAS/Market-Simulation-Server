// modules\dbconfig.js
const { createPostgresRepository } = require("npm-package-nodejs-utils-lda");
const DATABASE = "market-simulation-server";

/**
 * Cria um repository PostgreSQL.
 *
 * @param {string} options.database Nome do banco.
 * @param {string} options.table Nome da tabela.
 * @param {string} options.schema Nome do esquema.
 * @param {string} options.idColumn Nome da coluna de ID.
 *
 * @returns {Object}
 */
// function createPostgresRepository({ database, table, schema, idColumn })

module.exports = {
  account: createPostgresRepository({
    database: DATABASE,
    table: "account",
    schema: "public",
    idColumn: "cod_account",
  }),

  asset: createPostgresRepository({
    database: DATABASE,
    table: "asset",
    schema: "public",
    idColumn: "cod_asset",
  }),

  category: createPostgresRepository({
    database: DATABASE,
    table: "category",
    schema: "public",
    idColumn: "cod_category",
  }),

  marketEvent: createPostgresRepository({
    database: DATABASE,
    table: "marketEvent",
    schema: "public",
    idColumn: "cod_marketEvent",
  }),

  marketHistory: createPostgresRepository({
    database: DATABASE,
    table: "marketHistory",
    schema: "public",
    idColumn: "cod_marketHistory",
  }),

  marketState: createPostgresRepository({
    database: DATABASE,
    table: "marketState",
    schema: "public",
    idColumn: "cod_marketState",
  }),

  order: createPostgresRepository({
    database: DATABASE,
    table: "order",
    schema: "public",
    idColumn: "cod_order",
  }),

  portifolio: createPostgresRepository({
    database: DATABASE,
    table: "portifolio",
    schema: "public",
    idColumn: "cod_portifolio",
  }),

  positions: createPostgresRepository({
    database: DATABASE,
    table: "positions",
    schema: "public",
    idColumn: "cod_positions",
  }),

  trade: createPostgresRepository({
    database: DATABASE,
    table: "trade",
    schema: "public",
    idColumn: "cod_trade",
  }),

  logs: createPostgresRepository({
    database: DATABASE,
    table: "logs",
    schema: "public",
    idColumn: "cod_logs",
  }),

  settings: createPostgresRepository({
    database: DATABASE,
    table: "settings",
    schema: "public",
    idColumn: "cod_settings",
  }),
};
