import { z } from "zod";

export const documentTypes = ["IDENTITY", "PROOF_OF_ADDRESS"] as const;
const documentTypeSchema = z.enum(documentTypes);
const evidenceText = z.string().trim().min(1);

export const casePayloadSchema = z.object({
  applicant: z.object({ fullName: evidenceText, address: evidenceText }),
  documents: z.array(z.object({
    type: documentTypeSchema,
    fullName: evidenceText.optional(),
    address: evidenceText.optional(),
    expiresOn: z.iso.date(),
  })),
  riskFlags: z.array(z.object({ code: evidenceText, confirmed: z.boolean() })),
});

export const documentInputSchema = casePayloadSchema.pick({ documents: true }).extend({
  reviewDate: z.iso.date(),
});
export const identityInputSchema = casePayloadSchema.pick({ applicant: true, documents: true });
export const riskInputSchema = casePayloadSchema.pick({ riskFlags: true });

export const documentOutputSchema = z.object({
  issues: z.array(z.object({
    code: z.enum(["MISSING_DOCUMENT", "EXPIRED_DOCUMENT"]),
    documentType: documentTypeSchema,
  })),
});

export const identityOutputSchema = z.object({
  issues: z.array(z.object({
    code: z.enum(["IDENTITY_MISMATCH", "IDENTITY_FIELD_UNAVAILABLE"]),
    documentType: documentTypeSchema,
    field: z.enum(["fullName", "address"]),
  })),
});

export const riskOutputSchema = z.object({
  confirmedDisqualifiers: z.array(z.literal("SYNTHETIC_DISQUALIFIER")),
});

export const recommendationInputSchema = z.object({
  document: documentOutputSchema,
  identity: identityOutputSchema,
  risk: riskOutputSchema,
});

export const recommendationOutputSchema = z.object({
  recommendation: z.enum(["APPROVE", "MANUAL_REVIEW", "REJECT"]),
  reasonCodes: z.array(z.enum([
    "CHECKS_CLEAR", "MISSING_DOCUMENT", "EXPIRED_DOCUMENT",
    "IDENTITY_MISMATCH", "IDENTITY_FIELD_UNAVAILABLE", "SYNTHETIC_DISQUALIFIER",
  ])).min(1),
});
