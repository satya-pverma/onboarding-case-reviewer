import { z } from "zod";
import type { recommendationInputSchema, recommendationOutputSchema } from "../agents/contracts";

export const autonomyModeSchema = z.enum([
  "HUMAN_APPROVAL_REQUIRED",
  "HUMAN_REVIEW_ONLY_ON_EXCEPTION",
]);

export type Recommendation = z.infer<typeof recommendationOutputSchema>;
export type Findings = z.infer<typeof recommendationInputSchema>;
export type ReviewProposal = Recommendation & { findings: Findings };

export function applyAutonomyPolicy(
  mode: z.infer<typeof autonomyModeSchema>,
  proposal: ReviewProposal,
) {
  const { recommendation, findings } = proposal;
  if (
    mode === "HUMAN_REVIEW_ONLY_ON_EXCEPTION" &&
    recommendation === "APPROVE" &&
    findings.document.issues.length === 0 &&
    findings.identity.issues.length === 0 &&
    findings.risk.confirmedDisqualifiers.length === 0
  ) {
    return { status: "COMPLETED", result: { ...proposal, finalDecision: "APPROVE" } } as const;
  }
  return { status: "AWAITING_REVIEW", result: proposal } as const;
}
