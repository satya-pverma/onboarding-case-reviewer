import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import type { ReviewRoutes } from "../src/http/reviews";

it("validates review requests and handles creation, lookup, and duplicate decisions", async () => {
  const review = {
    id: 7,
    status: "AWAITING_REVIEW" as const,
    input: {},
    result: { recommendation: "APPROVE" },
    failureStage: null,
    error: null,
    startedAt: new Date(),
    finishedAt: new Date(),
    humanDecision: null,
    attempts: [],
  };
  const routes = {
    start: vi.fn<ReviewRoutes["start"]>().mockResolvedValue(7),
    find: vi.fn<ReviewRoutes["find"]>().mockResolvedValueOnce(review)
      .mockResolvedValueOnce(undefined).mockResolvedValue({
        ...review, status: "COMPLETED", result: { recommendation: "APPROVE", finalDecision: "REJECT" },
      }),
    decide: vi.fn<ReviewRoutes["decide"]>().mockResolvedValueOnce("recorded")
      .mockResolvedValueOnce("conflict"),
  };
  const server = createApp(async () => {}, async () => [], routes).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a TCP server address");
    const base = `http://127.0.0.1:${address.port}/api`;
    const post = (path: string, body: unknown) => fetch(base + path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });

    expect((await post("/cases/1/reviews", { autonomyMode: "invalid" })).status).toBe(400);
    expect(routes.start).not.toHaveBeenCalled();
    const created = await post("/cases/1/reviews", { autonomyMode: "HUMAN_APPROVAL_REQUIRED" });
    expect(created.status).toBe(201);
    expect(created.headers.get("location")).toBe("/api/reviews/7");
    expect(await created.json()).toMatchObject({ id: 7, status: "AWAITING_REVIEW" });
    expect((await fetch(base + "/reviews/8")).status).toBe(404);
    expect((await post("/reviews/7/decision", { decision: "REJECT" })).status).toBe(400);
    expect(routes.decide).not.toHaveBeenCalled();

    const decision = { reviewerId: "reviewer-1", decision: "REJECT", rationale: "Confirmed by reviewer" };
    const decided = await post("/reviews/7/decision", decision);
    expect(decided.status).toBe(200);
    expect(await decided.json()).toMatchObject({ status: "COMPLETED", result: { finalDecision: "REJECT" } });
    expect(routes.decide).toHaveBeenCalledWith(7, decision);
    expect((await post("/reviews/7/decision", decision)).status).toBe(409);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
