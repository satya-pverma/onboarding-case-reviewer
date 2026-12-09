// @ts-check
const { resolve } = require("node:path");
const { config } = require("dotenv");
const { z } = require("zod");

const databaseEnvSchema = z.object({
  DB_HOST: z.string().min(1).default("127.0.0.1"),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_NAME: z.string().min(1),
});

function readDatabaseConfig() {
  config({ path: resolve(__dirname, "../../.env"), quiet: true });
  const result = databaseEnvSchema.safeParse(process.env);
  if (!result.success) {
    const invalidKeys = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error(`Missing or invalid database settings in backend/.env (${invalidKeys.join(", ")})`);
  }

  const env = result.data;
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    connectTimeout: 5000,
  };
}

module.exports = { readDatabaseConfig };
