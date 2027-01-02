const SUPPORTED_DATABASE_DRIVERS = new Set(["postgres", "mongo"]);

export function resolveDatabaseDriver(value) {
  const driver = typeof value === "string" ? value.trim().toLowerCase() : "";

  if (!driver) return "postgres";
  if (SUPPORTED_DATABASE_DRIVERS.has(driver)) return driver;

  throw new Error(
    'MARKET_DATABASE_DRIVER must be either "postgres" or "mongo".',
  );
}
