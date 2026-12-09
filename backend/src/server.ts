import { resolve } from "node:path";
import { config } from "dotenv";
import { z } from "zod";
import { createApp } from "./app";
import { findCase, listCases } from "./db/cases";
import { createDatabasePool } from "./db/pool";
import { createReviewAudit } from "./db/reviewAudit";
import { findReview, recordHumanDecision } from "./db/reviews";
import { reviewCase } from "./orchestration/reviewCase";

config({ path: resolve(__dirname, "../.env"), quiet: true });

const port = z.coerce.number().int().min(1).max(65535).default(3000)
  .safeParse(process.env.PORT);

if (!port.success) {
  console.error("PORT must be an integer between 1 and 65535");
  process.exitCode = 1;
} else {
  let pool: ReturnType<typeof createDatabasePool> | undefined;
  const getPool = () => pool ??= createDatabasePool();
  const app = createApp(
    async () => {
      await getPool().query({ sql: "SELECT 1", timeout: 3000 });
    },
    () => listCases(getPool()),
    {
      async start(caseId, autonomyMode) {
        const database = getPool();
        const onboardingCase = await findCase(database, caseId);
        if (!onboardingCase) return undefined;
        const reviewDate = new Date().toISOString().slice(0, 10);
        const { runId } = await reviewCase(
          { caseId, payload: onboardingCase.payload, reviewDate, autonomyMode },
          createReviewAudit(database),
        );
        return runId;
      },
      find: (reviewId) => findReview(getPool(), reviewId),
      decide: (reviewId, decision) => recordHumanDecision(getPool(), reviewId, decision),
    },
  );
  const server = app.listen(port.data, () => {
    console.log(`Express server listening on port ${port.data}`);
  });
  server.on("error", (error) => {
    console.error("Express server failed to start", error.message);
    process.exitCode = 1;
  });
}
