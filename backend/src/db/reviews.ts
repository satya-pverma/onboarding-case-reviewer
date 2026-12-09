import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { completedAttemptsCondition } from "./reviewAudit";

export interface HumanDecision {
  reviewerId: string;
  decision: "APPROVE" | "REJECT";
  rationale: string;
}

interface ReviewRow extends RowDataPacket {
  id: number;
  status: "RUNNING" | "RECOMMENDATION_READY" | "AWAITING_REVIEW" | "COMPLETED";
  input: unknown;
  result: unknown;
  failureStage: string | null;
  error: unknown;
  startedAt: Date;
  finishedAt: Date | null;
  humanDecision: (HumanDecision & { createdAt: string }) | null;
  attempt: {
    agent: string;
    attemptNumber: number;
    status: string;
    input: unknown;
    output: unknown;
    error: unknown;
    startedAt: string;
    finishedAt: string | null;
  } | null;
}

export async function findReview(pool: Pool, reviewId: number) {
  const [rows] = await pool.execute<ReviewRow[]>(
    `SELECT r.id, r.status, r.input, r.result, r.failure_stage AS failureStage,
            r.error_details AS error, r.started_at AS startedAt, r.finished_at AS finishedAt,
            CASE WHEN h.run_id IS NOT NULL THEN JSON_OBJECT(
              'reviewerId', h.reviewer_id, 'decision', h.decision, 'rationale', h.rationale,
              'createdAt', h.created_at
            ) END AS humanDecision,
            CASE WHEN a.run_id IS NOT NULL THEN JSON_OBJECT(
              'agent', a.agent_name, 'attemptNumber', a.attempt_number, 'status', a.status,
              'input', a.input, 'output', a.output, 'error', a.error_details,
              'startedAt', a.started_at, 'finishedAt', a.finished_at
            ) END AS attempt
     FROM review_runs r
     LEFT JOIN human_decisions h ON h.run_id = r.id
     LEFT JOIN agent_attempts a ON a.run_id = r.id
     WHERE r.id = ?
     ORDER BY a.agent_name, a.attempt_number`,
    [reviewId],
  );
  if (!rows[0]) return undefined;
  const { attempt: firstAttempt, ...review } = rows[0];
  return { ...review, attempts: firstAttempt ? rows.map((row) => row.attempt) : [] };
}

export async function recordHumanDecision(pool: Pool, reviewId: number, decision: HumanDecision) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [updated] = await connection.execute<ResultSetHeader>(
      `UPDATE review_runs
       SET status = 'COMPLETED', result = JSON_SET(result, '$.finalDecision', ?),
           finished_at = CURRENT_TIMESTAMP(6)
       WHERE id = ? AND status = 'AWAITING_REVIEW' AND failure_stage IS NULL AND error_details IS NULL
         AND JSON_UNQUOTE(JSON_EXTRACT(result, '$.recommendation')) IN ('APPROVE', 'MANUAL_REVIEW', 'REJECT')
         AND JSON_CONTAINS_PATH(result, 'one', '$.finalDecision') = 0
         AND ${completedAttemptsCondition}`,
      [decision.decision, reviewId],
    );
    if (updated.affectedRows === 0) {
      const [rows] = await connection.execute<RowDataPacket[]>(
        "SELECT id FROM review_runs WHERE id = ?", [reviewId],
      );
      await connection.rollback();
      return rows.length === 0 ? "not_found" : "conflict";
    }
    await connection.execute(
      "INSERT INTO human_decisions (run_id, reviewer_id, decision, rationale) VALUES (?, ?, ?, ?)",
      [reviewId, decision.reviewerId, decision.decision, decision.rationale],
    );
    await connection.commit();
    return "recorded";
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
