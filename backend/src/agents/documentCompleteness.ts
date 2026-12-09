import type { z } from "zod";
import { documentTypes, type documentInputSchema, type documentOutputSchema } from "./contracts";

export function checkDocumentCompleteness(
  input: z.infer<typeof documentInputSchema>,
): z.infer<typeof documentOutputSchema> {
  const issues: z.infer<typeof documentOutputSchema>["issues"] = [];
  for (const documentType of documentTypes) {
    const documents = input.documents.filter((document) => document.type === documentType);
    if (documents.length === 0) {
      issues.push({ code: "MISSING_DOCUMENT", documentType });
    } else if (documents.every((document) => document.expiresOn < input.reviewDate)) {
      issues.push({ code: "EXPIRED_DOCUMENT", documentType });
    }
  }
  return { issues };
}
