// modules\dbconfig.js
import { createRepository, connectMongo } from "npm-package-nodejs-utils-lda";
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


export default {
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

const UNIQUE_INDEXES = {
  account: [{ accountId: 1 }],
  asset: [{ assetId: 1 }],
  category: [{ categoryId: 1 }, { slug: 1 }],
  marketEvent: [{ eventId: 1 }],
  marketHistory: [{ assetId: 1, sequence: 1 }],
  marketState: [{ assetId: 1 }],
  order: [{ orderId: 1 }],
  portifolio: [{ accountId: 1, assetId: 1 }],
  trade: [{ tradeId: 1 }],
};

let indexInitialization;

export async function initializeMongoIndexes() {
  if (!indexInitialization) {
    indexInitialization = (async () => {
      const client = await connectMongo();
      await Promise.all(
        Object.entries(UNIQUE_INDEXES).map(async ([collectionName, indexes]) => {
          const collection = client.db(DATABASE).collection(collectionName);
          await Promise.all(
            indexes.map((index) => collection.createIndex(index, { unique: true })),
          );
        }),
      );
    })();
  }

  try {
    await indexInitialization;
  } catch (error) {
    indexInitialization = null;
    throw error;
  }
}
