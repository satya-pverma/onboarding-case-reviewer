import { once } from "node:events";
import { expect, it } from "vitest";
import { createApp } from "../src/app";

it.each([
  {
    database: "up",
    checkDatabase: async () => {},
    statusCode: 200,
    status: "ok",
  },
  {
    database: "down",
    checkDatabase: async () => { throw new Error("Database unavailable"); },
    statusCode: 503,
    status: "degraded",
  },
])("reports server health when the database is $database", async (scenario) => {
  const server = createApp(scenario.checkDatabase, async () => []).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP server address");
    }
    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    expect(response.status).toBe(scenario.statusCode);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      status: scenario.status,
      server: "up",
      database: scenario.database,
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
