import type { Pool, ResultSetHeader } from "mysql2/promise";
import { ZodError } from "zod";
import type { ReviewAudit } from "../orchestration/reviewAudit";

export const completedAttemptsCondition = `(
  SELECT COUNT(DISTINCT agent_name)
  FROM agent_attempts
  WHERE run_id = review_runs.id AND status = 'SUCCEEDED'
) = 4 AND NOT EXISTS (
  SELECT 1 FROM agent_attempts
  WHERE run_id = review_runs.id AND status <> 'SUCCEEDED'
)`;

function encodeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? JSON.stringify({ unavailable: typeof value });
  } catch {
    return JSON.stringify({ unavailable: "not JSON serializable" });
  }
}

function encodeError(cause: unknown): string {
  if (cause instanceof ZodError) {
    return encodeJson({ name: cause.name, issues: cause.issues });
  }
  if (cause instanceof Error) {
    return encodeJson({ name: cause.name, message: cause.message });
  }
  return encodeJson({ thrown: cause });
}

export function createReviewAudit(pool: Pool): ReviewAudit {
  return {
    async startRun(input) {
      const [result] = await pool.execute<ResultSetHeader>(
        "INSERT INTO review_runs (input, status) VALUES (?, 'RUNNING')",
        [encodeJson(input)],
      );
      return result.insertId;
    },
    async startAttempt({ runId, agent, attemptNumber }, input) {
      await pool.execute(
        `INSERT INTO agent_attempts (run_id, agent_name, attempt_number, input, status)
         VALUES (?, ?, ?, ?, 'RUNNING')`,
        [runId, agent, attemptNumber, encodeJson(input)],
      );
    },
    async finishAttempt({ runId, agent, attemptNumber }, outcome) {
      const [result] = await pool.execute<ResultSetHeader>(
        `UPDATE agent_attempts
         SET status = ?, output = ?, error_details = ?, finished_at = CURRENT_TIMESTAMP(6)
         WHERE run_id = ? AND agent_name = ? AND attempt_number = ? AND status = 'RUNNING'`,
        [
          outcome.status,
          "output" in outcome ? encodeJson(outcome.output) : null,
          "cause" in outcome ? encodeError(outcome.cause) : null,
          runId, agent, attemptNumber,
        ],
      );
      if (result.affectedRows !== 1) throw new Error("Expected one running agent attempt");
    },
    async finishRun(runId, outcome) {
      const proposal = "result" in outcome ? outcome.result : null;
      const resultPayload = proposal && {
        recommendation: proposal.recommendation,
        reasonCodes: proposal.reasonCodes,
        findings: proposal.findings,
        ...(outcome.status === "COMPLETED" && { finalDecision: outcome.result.finalDecision }),
      };
      const [result] = await pool.execute<ResultSetHeader>(
        `UPDATE review_runs
         SET status = ?, result = ?, failure_stage = ?, error_details = ?, finished_at = CURRENT_TIMESTAMP(6)
         WHERE id = ? AND status = 'RUNNING'
           AND (? <> 'COMPLETED' OR (
             JSON_UNQUOTE(JSON_EXTRACT(input, '$.autonomyMode')) = 'HUMAN_REVIEW_ONLY_ON_EXCEPTION'
             AND ${completedAttemptsCondition}
           ))`,
        [
          outcome.status,
          resultPayload ? encodeJson(resultPayload) : null,
          "stage" in outcome ? outcome.stage : null,
          "cause" in outcome ? encodeError(outcome.cause) : null,
          runId,
          outcome.status,
        ],
      );
      if (result.affectedRows !== 1) throw new Error("Review run cannot transition to the requested status");
    },
  };
}
