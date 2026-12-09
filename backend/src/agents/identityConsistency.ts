import type { z } from "zod";
import type { identityInputSchema, identityOutputSchema } from "./contracts";

export function checkIdentityConsistency(
  input: z.infer<typeof identityInputSchema>,
): z.infer<typeof identityOutputSchema> {
  const issues: z.infer<typeof identityOutputSchema>["issues"] = [];
  for (const document of input.documents) {
    const fields = document.type === "PROOF_OF_ADDRESS" || document.address !== undefined
      ? (["fullName", "address"] as const)
      : (["fullName"] as const);
    for (const field of fields) {
      const value = document[field];
      if (value === undefined) {
        issues.push({ code: "IDENTITY_FIELD_UNAVAILABLE", documentType: document.type, field });
      } else if (normalize(value) !== normalize(input.applicant[field])) {
        issues.push({ code: "IDENTITY_MISMATCH", documentType: document.type, field });
      }
    }
  }
  return { issues };
}

function normalize(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
