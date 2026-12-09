import { expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { casePayloadSchema } from "../src/agents/contracts";
import { checkDocumentCompleteness } from "../src/agents/documentCompleteness";
import { checkIdentityConsistency } from "../src/agents/identityConsistency";
import { checkRiskIndicators } from "../src/agents/riskIndicator";
import { recommend } from "../src/agents/recommendation";
import { reviewCase } from "../src/orchestration/reviewCase";
import type { ReviewAudit } from "../src/orchestration/reviewAudit";

function mockAudit() {
  return {
    startRun: vi.fn<ReviewAudit["startRun"]>().mockResolvedValue(1),
    startAttempt: vi.fn<ReviewAudit["startAttempt"]>().mockResolvedValue(undefined),
    finishAttempt: vi.fn<ReviewAudit["finishAttempt"]>().mockResolvedValue(undefined),
    finishRun: vi.fn<ReviewAudit["finishRun"]>().mockResolvedValue(undefined),
  };
}

const clean = casePayloadSchema.parse({
  applicant: { fullName: "Avery Example", address: "10 Sample Lane" },
  documents: [
    { type: "IDENTITY", fullName: "avery example", expiresOn: "2026-12-09" },
    {
      type: "PROOF_OF_ADDRESS", fullName: "Avery Example",
      address: "10  Sample Lane", expiresOn: "2099-12-31",
    },
  ],
  riskFlags: [],
});
const reviewDate = "2026-12-09";
const autonomyMode = "HUMAN_REVIEW_ONLY_ON_EXCEPTION";
const expired = {
  ...clean,
  documents: clean.documents.map((document) => document.type === "PROOF_OF_ADDRESS"
    ? { ...document, expiresOn: "2000-01-01" }
    : document),
};

it.each([
  { payload: clean, decision: "APPROVE", reason: "CHECKS_CLEAR" },
  { payload: expired, decision: "MANUAL_REVIEW", reason: "EXPIRED_DOCUMENT" },
  {
    payload: { ...clean, riskFlags: [{ code: "SYNTHETIC_DISQUALIFIER", confirmed: true }] },
    decision: "REJECT", reason: "SYNTHETIC_DISQUALIFIER",
  },
  {
    payload: { ...expired, riskFlags: [{ code: "SYNTHETIC_DISQUALIFIER", confirmed: true }] },
    decision: "REJECT", reason: "SYNTHETIC_DISQUALIFIER",
  },
].flatMap((fixture) => [
  { ...fixture, mode: "HUMAN_APPROVAL_REQUIRED" },
  { ...fixture, mode: autonomyMode },
]))("recommends $decision for $reason in $mode", async ({ payload, decision, reason, mode }) => {
  const audit = mockAudit();
  const result = await reviewCase({ payload, reviewDate, autonomyMode: mode }, audit);
  const canApprove = mode === autonomyMode && decision === "APPROVE";
  expect(result).toMatchObject({
    status: canApprove ? "COMPLETED" : "AWAITING_REVIEW",
    recommendation: decision, reasonCodes: [reason],
  });
  const persisted = audit.finishRun.mock.calls[0]?.[1];
  if (canApprove) {
    expect(result).toHaveProperty("finalDecision", "APPROVE");
    expect(persisted).toHaveProperty("result.finalDecision", "APPROVE");
  } else {
    expect(result).not.toHaveProperty("finalDecision");
    expect(persisted).not.toHaveProperty("result.finalDecision");
  }
});

it("keeps a proposal awaiting review even if the agent attempts to override the findings", async () => {
  const result = await reviewCase({ payload: expired, reviewDate, autonomyMode }, mockAudit(), {
    document: checkDocumentCompleteness,
    identity: checkIdentityConsistency,
    risk: checkRiskIndicators,
    recommendation: (findings) => {
      findings.document.issues.length = 0;
      return { recommendation: "APPROVE", reasonCodes: ["CHECKS_CLEAR"], finalDecision: "APPROVE" };
    },
  });
  expect(result).toMatchObject({
    status: "AWAITING_REVIEW",
    findings: { document: { issues: [{ code: "EXPIRED_DOCUMENT" }] } },
  });
  expect(result).not.toHaveProperty("finalDecision");
});

it("waits for document findings and passes validated findings to recommendation", async () => {
  const documentResult = {
    ...checkDocumentCompleteness({ documents: clean.documents, reviewDate }),
    unvalidatedField: true,
  };
  let completeDocument: (output: typeof documentResult) => void = () => {};
  const pendingDocument = new Promise<typeof documentResult>((resolve) => {
    completeDocument = resolve;
  });
  const agents = {
    document: vi.fn(() => pendingDocument),
    identity: vi.fn(checkIdentityConsistency),
    risk: vi.fn(checkRiskIndicators),
    recommendation: vi.fn(recommend),
  };

  const audit = mockAudit();
  const pendingReview = reviewCase({ payload: clean, reviewDate, autonomyMode }, audit, agents);
  await vi.waitFor(() => expect(agents.document).toHaveBeenCalledOnce());
  expect(agents.document).toHaveBeenCalledOnce();
  expect(agents.identity).not.toHaveBeenCalled();
  expect(audit.finishRun).not.toHaveBeenCalled();
  completeDocument(documentResult);
  await pendingReview;

  expect(agents.identity).toHaveBeenCalledBefore(agents.risk);
  expect(agents.risk).toHaveBeenCalledBefore(agents.recommendation);
  expect(agents.recommendation).toHaveBeenCalledWith({
    document: { issues: [] },
    identity: { issues: [] },
    risk: { confirmedDisqualifiers: [] },
  });
  expect(audit.startAttempt).toHaveBeenCalledBefore(agents.document);
  expect(audit.finishAttempt).toHaveBeenNthCalledWith(
    1, { runId: 1, agent: "document", attemptNumber: 1 },
    { status: "SUCCEEDED", output: documentResult },
  );
  expect(audit.finishAttempt.mock.invocationCallOrder[0])
    .toBeLessThan(agents.identity.mock.invocationCallOrder[0]);
  expect(audit.finishAttempt).toHaveBeenCalledTimes(4);
  expect(audit.finishRun).toHaveBeenCalledWith(1, {
    status: "COMPLETED",
    result: expect.objectContaining({ recommendation: "APPROVE", finalDecision: "APPROVE" }),
  });
});

const stages = [
  { name: "document", invalidOutput: '{"issues":null}' },
  { name: "identity", invalidOutput: '{"issues":[{"code":"UNKNOWN"}]}' },
  { name: "risk", invalidOutput: '{"confirmedDisqualifiers":["UNKNOWN"]}' },
  { name: "recommendation", invalidOutput: '{"recommendation":"UNKNOWN"}' },
] as const;

it.each(stages.flatMap((stage) => [
  { ...stage, failure: "invalid output" },
  { ...stage, failure: "unrecoverable error" },
]))("stops after $name produces $failure", async ({ name, invalidOutput, failure }) => {
  const agentError = new Error("Agent could not complete its check");
  const agents = {
    document: vi.fn(checkDocumentCompleteness),
    identity: vi.fn(checkIdentityConsistency),
    risk: vi.fn(checkRiskIndicators),
    recommendation: vi.fn(recommend),
  };
  const execute = vi.fn(async () => {
    if (failure === "unrecoverable error") throw agentError;
    return JSON.parse(invalidOutput);
  });

  const audit = mockAudit();
  const result = await reviewCase({ payload: clean, reviewDate, autonomyMode }, audit, { ...agents, [name]: execute });
  const cause = failure === "unrecoverable error" ? agentError : expect.any(ZodError);
  expect(result).toEqual({
    runId: 1,
    status: "AWAITING_REVIEW",
    failure: { stage: name, cause },
  });

  expect(execute).toHaveBeenCalledOnce();
  const failedIndex = stages.findIndex((stage) => stage.name === name);
  expect(audit.startAttempt).toHaveBeenCalledTimes(failedIndex + 1);
  expect(audit.finishAttempt).toHaveBeenLastCalledWith(
    { runId: 1, agent: name, attemptNumber: 1 },
    failure === "unrecoverable error"
      ? { status: "FAILED", cause }
      : { status: "INVALID_OUTPUT", cause, output: JSON.parse(invalidOutput) },
  );
  expect(audit.finishRun).toHaveBeenCalledWith(1, { status: "AWAITING_REVIEW", stage: name, cause });
  for (const stage of stages.slice(0, failedIndex)) {
    expect(agents[stage.name]).toHaveBeenCalledOnce();
  }
  for (const stage of stages.slice(failedIndex + 1)) {
    expect(agents[stage.name]).not.toHaveBeenCalled();
  }
});

it.each([
  { payload: {}, reviewDate, autonomyMode },
  { payload: clean, reviewDate: "invalid-date", autonomyMode },
  { payload: clean, reviewDate, autonomyMode: "invalid-mode" },
])("awaits review when input validation fails", async (input) => {
  const agents = {
    document: vi.fn(checkDocumentCompleteness),
    identity: vi.fn(checkIdentityConsistency),
    risk: vi.fn(checkRiskIndicators),
    recommendation: vi.fn(recommend),
  };

  const audit = mockAudit();
  expect(await reviewCase(input, audit, agents)).toEqual({
    runId: 1,
    status: "AWAITING_REVIEW",
    failure: { stage: "input", cause: expect.any(ZodError) },
  });
  expect(audit.startAttempt).not.toHaveBeenCalled();
  expect(audit.finishRun).toHaveBeenCalledWith(1, {
    status: "AWAITING_REVIEW", stage: "input", cause: expect.any(ZodError),
  });
  for (const agent of Object.values(agents)) {
    expect(agent).not.toHaveBeenCalled();
  }
});

it("does not invoke an agent when its attempt cannot be recorded", async () => {
  const audit = mockAudit();
  audit.startAttempt.mockRejectedValue(new Error("Audit write failed"));
  const agents = {
    document: vi.fn(checkDocumentCompleteness),
    identity: checkIdentityConsistency,
    risk: checkRiskIndicators,
    recommendation: recommend,
  };
  await expect(reviewCase({ payload: clean, reviewDate, autonomyMode }, audit, agents))
    .rejects.toThrow("Audit write failed");
  expect(agents.document).not.toHaveBeenCalled();
  expect(audit.finishRun).not.toHaveBeenCalled();
});

it("reports a missing required document", () => {
  const documents = clean.documents.filter((document) => document.type === "IDENTITY");
  expect(checkDocumentCompleteness({ documents, reviewDate }).issues).toEqual([
    { code: "MISSING_DOCUMENT", documentType: "PROOF_OF_ADDRESS" },
  ]);
});

it("reports mismatched and unavailable identity fields", () => {
  expect(checkIdentityConsistency({
    applicant: clean.applicant,
    documents: [{ type: "PROOF_OF_ADDRESS", address: "99 Sample Lane", expiresOn: "2099-12-31" }],
  }).issues).toEqual([
    { code: "IDENTITY_FIELD_UNAVAILABLE", documentType: "PROOF_OF_ADDRESS", field: "fullName" },
    { code: "IDENTITY_MISMATCH", documentType: "PROOF_OF_ADDRESS", field: "address" },
  ]);
});

it("only recognizes confirmed synthetic disqualifiers", () => {
  expect(checkRiskIndicators({
    riskFlags: [
      { code: "SYNTHETIC_DISQUALIFIER", confirmed: false },
      { code: "OTHER_FLAG", confirmed: true },
    ],
  }).confirmedDisqualifiers).toEqual([]);
});
