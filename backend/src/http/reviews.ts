import { json, Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import type { findReview, HumanDecision, recordHumanDecision } from "../db/reviews";
import { autonomyModeSchema } from "../orchestration/autonomyPolicy";

export interface ReviewRoutes {
  start(caseId: number, autonomyMode: z.infer<typeof autonomyModeSchema>): Promise<number | undefined>;
  find(reviewId: number): ReturnType<typeof findReview>;
  decide(reviewId: number, decision: HumanDecision): ReturnType<typeof recordHumanDecision>;
}

const idSchema = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int());
const startSchema = z.strictObject({ autonomyMode: autonomyModeSchema });
const decisionSchema = z.strictObject({
  reviewerId: z.string().trim().min(1).max(100),
  decision: z.enum(["APPROVE", "REJECT"]),
  rationale: z.string().trim().min(1).max(1000),
});

export function createReviewRouter(reviews: ReviewRoutes) {
  const router = Router();

  router.post("/cases/:caseId/reviews", json(), async (request, response) => {
    const id = idSchema.safeParse(request.params.caseId);
    const body = startSchema.safeParse(request.body);
    if (!id.success || !body.success || id.data > 4_294_967_295) {
      response.status(400).json({ error: "Expected a valid case ID and autonomy mode" });
      return;
    }
    const reviewId = await reviews.start(id.data, body.data.autonomyMode);
    if (reviewId === undefined) {
      response.status(404).json({ error: "Case not found" });
      return;
    }
    const review = await reviews.find(reviewId);
    if (!review) throw new Error("Created review could not be retrieved");
    response.location(`/api/reviews/${reviewId}`).status(201).json(review);
  });

  router.get("/reviews/:reviewId", async (request, response) => {
    const id = idSchema.safeParse(request.params.reviewId);
    if (!id.success) {
      response.status(400).json({ error: "Invalid review ID" });
      return;
    }
    const review = await reviews.find(id.data);
    if (!review) {
      response.status(404).json({ error: "Review not found" });
      return;
    }
    response.json(review);
  });

  router.post("/reviews/:reviewId/decision", json(), async (request, response) => {
    const id = idSchema.safeParse(request.params.reviewId);
    const body = decisionSchema.safeParse(request.body);
    if (!id.success || !body.success) {
      response.status(400).json({ error: "Expected a valid review ID, reviewer ID, decision, and rationale" });
      return;
    }
    const outcome = await reviews.decide(id.data, body.data);
    if (outcome === "not_found") {
      response.status(404).json({ error: "Review not found" });
      return;
    }
    if (outcome === "conflict") {
      response.status(409).json({ error: "Review is not eligible for a human decision" });
      return;
    }
    const review = await reviews.find(id.data);
    if (!review) throw new Error("Decided review could not be retrieved");
    response.json(review);
  });

  const handleError: ErrorRequestHandler = (error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    if (error.type === "entity.parse.failed") {
      response.status(400).json({ error: "Invalid JSON request body" });
      return;
    }
    if (error.type === "entity.too.large") {
      response.status(413).json({ error: "Request body is too large" });
      return;
    }
    console.error("Review API request failed", error.code ?? error.name);
    response.status(500).json({ error: "Review request failed" });
  };
  router.use(handleError);
  return router;
}
