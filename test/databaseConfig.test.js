import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDatabaseDriver } from "../src/config/databaseDriver.js";

test("database driver defaults to PostgreSQL when unset", () => {
  assert.equal(resolveDatabaseDriver(undefined), "postgres");
  assert.equal(resolveDatabaseDriver(""), "postgres");
});

test("database driver accepts PostgreSQL and MongoDB", () => {
  assert.equal(resolveDatabaseDriver("postgres"), "postgres");
  assert.equal(resolveDatabaseDriver(" MONGO "), "mongo");
});

test("database driver rejects unsupported values", () => {
  assert.throws(
    () => resolveDatabaseDriver("mysql"),
    /MARKET_DATABASE_DRIVER must be either "postgres" or "mongo"/,
  );
});
