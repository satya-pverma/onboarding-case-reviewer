import { createPool } from "mysql2/promise";
import { readDatabaseConfig } from "./config.cjs";

export function createDatabasePool() {
  return createPool(readDatabaseConfig());
}
