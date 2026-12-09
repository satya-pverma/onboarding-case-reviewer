const { readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { createConnection } = require("mysql2/promise");
const { readDatabaseConfig } = require("../src/db/config.cjs");

async function migrate() {
  const connection = await createConnection(readDatabaseConfig());
  try {
    for (const migration of [
      "001_cases.sql", "002_seed_cases.sql", "003_review_audit.sql", "004_agent_attempts.sql",
      "005_review_completion.sql", "006_human_decisions.sql",
    ]) {
      const sql = await readFile(resolve(__dirname, "../db", migration), "utf8");
      await connection.query(sql);
      console.log(`Applied ${migration}`);
    }
  } finally {
    await connection.end();
  }
}

void migrate().catch((error) => {
  console.error("Migration failed:", error.message);
  process.exitCode = 1;
});
