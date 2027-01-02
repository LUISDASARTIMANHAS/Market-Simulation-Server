import { resolveDatabaseDriver } from "./databaseDriver.js";

export const databaseDriver = resolveDatabaseDriver(
  process.env.MARKET_DATABASE_DRIVER,
);

const databaseConfig = await import(`./${databaseDriver}.dbconfig.mjs`);

export async function initializeSelectedDatabase() {
  if (databaseDriver !== "mongo") return;
  await databaseConfig.initializeMongoIndexes();
}

export default databaseConfig.default;
