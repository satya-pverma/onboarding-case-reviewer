import { once } from "node:events";
import { expect, it } from "vitest";
import { createApp } from "../src/app";

it("returns cases from the repository as JSON", async () => {
  const cases = [{ id: 1, fixtureKey: "clean", payload: { riskFlags: [] } }];
  const server = createApp(async () => {}, async () => cases).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP server address");
    }
    const response = await fetch(`http://127.0.0.1:${address.port}/api/cases`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(cases);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
