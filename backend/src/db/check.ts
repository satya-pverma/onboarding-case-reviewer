import { createDatabasePool } from "./pool";

async function checkDatabase() {
  const pool = createDatabasePool();
  try {
    await pool.query("SELECT 1");
    console.log("MySQL connection verified");
  } finally {
    await pool.end();
  }
}

void checkDatabase().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown error";
  console.error("MySQL connection check failed", message);
  process.exitCode = 1;
});
