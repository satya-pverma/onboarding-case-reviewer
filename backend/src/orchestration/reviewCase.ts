import { z } from "zod";
import {
  casePayloadSchema,
  documentInputSchema,
  documentOutputSchema,
  identityOutputSchema,
  recommendationOutputSchema,
  riskOutputSchema,
} from "../agents/contracts";
import { checkDocumentCompleteness } from "../agents/documentCompleteness";
import { checkIdentityConsistency } from "../agents/identityConsistency";
import { recommend } from "../agents/recommendation";
import { checkRiskIndicators } from "../agents/riskIndicator";
import type { AgentName, ReviewAudit, ReviewInput } from "./reviewAudit";
import { applyAutonomyPolicy, autonomyModeSchema, type ReviewProposal } from "./autonomyPolicy";

const defaultAgents = {
  document: checkDocumentCompleteness,
  identity: checkIdentityConsistency,
  risk: checkRiskIndicators,
  recommendation: recommend,
};

type ReviewAgents = {
  [Name in keyof typeof defaultAgents]: (
    input: Parameters<(typeof defaultAgents)[Name]>[0],
  ) => ReturnType<(typeof defaultAgents)[Name]> | Promise<ReturnType<(typeof defaultAgents)[Name]>>;
};

const reviewInputSchema = z.object({
  payload: casePayloadSchema,
  reviewDate: documentInputSchema.shape.reviewDate,
  autonomyMode: autonomyModeSchema,
});

export type ReviewResult =
  | ({ runId: number; status: "COMPLETED"; finalDecision: "APPROVE" } & ReviewProposal)
  | ({ runId: number; status: "AWAITING_REVIEW" } & ReviewProposal)
  | { runId: number; status: "AWAITING_REVIEW"; failure: { stage: "input" | AgentName; cause: unknown } };

class AgentFailure extends Error {
  constructor(readonly stage: AgentName, cause: unknown) {
    super(`Review agent failed: ${stage}`, { cause });
  }
}

async function runAgent<Input, Output>(
  audit: ReviewAudit,
  runId: number,
  agent: AgentName,
  input: Input,
  execute: (input: Input) => Output | Promise<Output>,
  schema: z.ZodType<Output>,
): Promise<Output> {
  const attempt = { runId, agent, attemptNumber: 1 };
  await audit.startAttempt(attempt, input);

  let output: Output;
  try {
    output = await execute(input);
  } catch (cause) {
    await audit.finishAttempt(attempt, { status: "FAILED", cause });
    throw new AgentFailure(agent, cause);
  }

  const parsed = schema.safeParse(output);
  if (!parsed.success) {
    await audit.finishAttempt(attempt, { status: "INVALID_OUTPUT", output, cause: parsed.error });
    throw new AgentFailure(agent, parsed.error);
  }

  await audit.finishAttempt(attempt, { status: "SUCCEEDED", output });
  return parsed.data;
}

export async function reviewCase(
  input: ReviewInput,
  audit: ReviewAudit,
  agents: ReviewAgents = defaultAgents,
): Promise<ReviewResult> {
  const runId = await audit.startRun(input);
  const parsed = reviewInputSchema.safeParse(input);
  if (!parsed.success) {
    const cause = parsed.error;
    await audit.finishRun(runId, { status: "AWAITING_REVIEW", stage: "input", cause });
    return { runId, status: "AWAITING_REVIEW", failure: { stage: "input", cause } };
  }

  const { payload: { applicant, documents, riskFlags }, reviewDate, autonomyMode } = parsed.data;
  try {
    const document = await runAgent(audit, runId, "document", { documents, reviewDate }, agents.document, documentOutputSchema);
    const identity = await runAgent(audit, runId, "identity", { applicant, documents }, agents.identity, identityOutputSchema);
    const risk = await runAgent(audit, runId, "risk", { riskFlags }, agents.risk, riskOutputSchema);
    const findings = { document, identity, risk };
    const proposal = await runAgent(
      audit, runId, "recommendation", findings,
      // Give the agent its own copy so policy checks use the supervisor's validated findings.
      (input) => agents.recommendation(structuredClone(input)), recommendationOutputSchema,
    );
    const reviewProposal = { ...proposal, findings };
    const outcome = applyAutonomyPolicy(autonomyMode, reviewProposal);
    await audit.finishRun(runId, outcome);
    if (outcome.status === "COMPLETED") {
      return { runId, status: outcome.status, ...outcome.result };
    }
    return { runId, status: "AWAITING_REVIEW", ...reviewProposal };
  } catch (error) {
    if (!(error instanceof AgentFailure)) throw error;
    const { stage, cause } = error;
    await audit.finishRun(runId, { status: "AWAITING_REVIEW", stage, cause });
    return { runId, status: "AWAITING_REVIEW", failure: { stage, cause } };
  }
}
