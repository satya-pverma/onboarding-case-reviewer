import express from "express";
import type { OnboardingCase } from "./db/cases";
import { createReviewRouter, type ReviewRoutes } from "./http/reviews";

export function createApp(
  checkDatabase: () => Promise<void>,
  listCases: () => Promise<OnboardingCase[]>,
  reviews?: ReviewRoutes,
) {
  const app = express();

  app.get("/health", async (_request, response) => {
    response.set("Cache-Control", "no-store");
    try {
      await checkDatabase();
    } catch {
      response.status(503).json({ status: "degraded", server: "up", database: "down" });
      return;
    }
    response.json({ status: "ok", server: "up", database: "up" });
  });

  app.get("/api/cases", async (_request, response) => {
    try {
      response.json(await listCases());
    } catch (error) {
      console.error("Failed to fetch cases", error instanceof Error ? error.name : "Unknown error");
      response.status(500).json({ error: "Failed to fetch cases" });
    }
  });

  if (reviews) app.use("/api", createReviewRouter(reviews));
  return app;
}
