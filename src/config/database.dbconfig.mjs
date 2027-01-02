import { resolveDatabaseDriver } from "./databaseDriver.js";

export const databaseDriver = resolveDatabaseDriver(
  process.env.MARKET_DATABASE_DRIVER,
);

const databaseConfig = await import(`./${databaseDriver}.dbconfig.mjs`);

export default databaseConfig.default;
