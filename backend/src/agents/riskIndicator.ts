import type { z } from "zod";
import type { riskInputSchema, riskOutputSchema } from "./contracts";

export function checkRiskIndicators(
  input: z.infer<typeof riskInputSchema>,
): z.infer<typeof riskOutputSchema> {
  const hasDisqualifier = input.riskFlags.some(
    (flag) => flag.code === "SYNTHETIC_DISQUALIFIER" && flag.confirmed,
  );
  return { confirmedDisqualifiers: hasDisqualifier ? ["SYNTHETIC_DISQUALIFIER"] : [] };
}
