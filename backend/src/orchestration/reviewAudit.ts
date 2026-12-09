export type AgentName = "document" | "identity" | "risk" | "recommendation";

export interface AttemptKey {
  runId: number;
  agent: AgentName;
  attemptNumber: number;
}

export type AttemptOutcome =
  | { status: "SUCCEEDED"; output: unknown }
  | { status: "INVALID_OUTPUT"; output: unknown; cause: unknown }
  | { status: "FAILED"; cause: unknown };

export type RunOutcome =
  | { status: "COMPLETED"; result: ReviewProposal & { finalDecision: "APPROVE" } }
  | { status: "AWAITING_REVIEW"; result: ReviewProposal }
  | { status: "AWAITING_REVIEW"; stage: "input" | AgentName; cause: unknown };

export interface ReviewAudit {
  startRun(input: ReviewInput): Promise<number>;
  startAttempt(attempt: AttemptKey, input: unknown): Promise<void>;
  finishAttempt(attempt: AttemptKey, outcome: AttemptOutcome): Promise<void>;
  finishRun(runId: number, outcome: RunOutcome): Promise<void>;
}
import type { ReviewProposal } from "./autonomyPolicy";

export interface ReviewInput {
  caseId?: number;
  payload: unknown;
  reviewDate: string;
  autonomyMode: string;
}

