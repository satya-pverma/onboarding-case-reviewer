import type { z } from "zod";
import type { recommendationInputSchema, recommendationOutputSchema } from "./contracts";

export function recommend(
  findings: z.infer<typeof recommendationInputSchema>,
): z.infer<typeof recommendationOutputSchema> {
  const { document, identity, risk } = findings;
  if (risk.confirmedDisqualifiers.length > 0) {
    return { recommendation: "REJECT", reasonCodes: risk.confirmedDisqualifiers };
  }

  const reasonCodes = [...new Set([...document.issues, ...identity.issues].map((issue) => issue.code))];
  if (reasonCodes.length > 0) {
    return { recommendation: "MANUAL_REVIEW", reasonCodes };
  }

  return { recommendation: "APPROVE", reasonCodes: ["CHECKS_CLEAR"] };
}
