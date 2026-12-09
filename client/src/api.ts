export type AutonomyMode = 'HUMAN_APPROVAL_REQUIRED' | 'HUMAN_REVIEW_ONLY_ON_EXCEPTION'
export type Decision = 'APPROVE' | 'REJECT'

export interface OnboardingCase {
  id: number
  fixtureKey: string
  payload: {
    applicant: { fullName: string; address: string }
    documents: { type: string; expiresOn: string }[]
    riskFlags: { code: string; confirmed: boolean }[]
  }
}

export interface Review {
  id: number
  status: 'RUNNING' | 'RECOMMENDATION_READY' | 'AWAITING_REVIEW' | 'COMPLETED'
  input: { caseId?: number; autonomyMode: AutonomyMode; reviewDate: string }
  result: { recommendation: Decision | 'MANUAL_REVIEW'; reasonCodes: string[]; finalDecision?: Decision } | null
  failureStage: string | null
  error: unknown
  humanDecision: { reviewerId: string; decision: Decision; rationale: string } | null
  attempts: {
    agent: string
    attemptNumber: number
    status: string
    input: unknown
    output: unknown
    error: unknown
  }[]
}

async function request<Result>(path: string, body?: object, signal?: AbortSignal): Promise<Result> {
  const response = await fetch(`/api${path}`, {
    signal,
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if (!response.ok) {
    const details = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(details?.error ?? `Request failed (${response.status})`)
  }
  return response.json() as Promise<Result>
}

export const api = {
  listCases: (signal: AbortSignal) => request<OnboardingCase[]>('/cases', undefined, signal),
  createReview: (caseId: number, autonomyMode: AutonomyMode) =>
    request<Review>(`/cases/${caseId}/reviews`, { autonomyMode }),
  getReview: (reviewId: string) => request<Review>(`/reviews/${encodeURIComponent(reviewId)}`),
  submitDecision: (reviewId: number, decision: { reviewerId: string; decision: Decision; rationale: string }) =>
    request<Review>(`/reviews/${reviewId}/decision`, decision),
}
