import { useEffect, useState, type FormEvent } from 'react'
import { api, type AutonomyMode, type Decision, type OnboardingCase, type Review } from './api'
import './App.css'

const caseLabels: Record<string, string> = {
  clean: 'Clean case',
  expired_address_document: 'Expired address document',
  confirmed_disqualifying_flag: 'Confirmed disqualifying flag',
}

const agentLabels: Record<string, string> = {
  document: 'Document completeness',
  identity: 'Identity consistency',
  risk: 'Risk indicators',
  recommendation: 'Recommendation',
}

const modeLabels: Record<AutonomyMode, string> = {
  HUMAN_APPROVAL_REQUIRED: 'Human approval required',
  HUMAN_REVIEW_ONLY_ON_EXCEPTION: 'Human review only on exception',
}

function label(value: string) {
  const text = value.replaceAll('_', ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function ReviewDetails({ review, busy, onDecision }: {
  review: Review
  busy: boolean
  onDecision: (decision: { reviewerId: string; decision: Decision; rationale: string }) => void
}) {
  const canDecide = review.status === 'AWAITING_REVIEW' && review.result?.recommendation
    && !review.failureStage && !review.error && !review.result.finalDecision

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    onDecision({
      reviewerId: String(data.get('reviewerId')).trim(),
      decision: data.get('decision') === 'REJECT' ? 'REJECT' : 'APPROVE',
      rationale: String(data.get('rationale')).trim(),
    })
  }

  return (
    <section className="panel" aria-labelledby="review-heading">
      <div className="section-heading">
        <div>
          <h2 id="review-heading">Review #{review.id}</h2>
          <p>{review.input.caseId && `Case #${review.input.caseId} · `}{review.input.reviewDate}</p>
        </div>
        <span className="badge" data-status={review.status}>{label(review.status)}</span>
      </div>
      <dl className="outcomes">
        <div><dt>Agent recommendation</dt><dd>{review.result ? label(review.result.recommendation) : 'Unavailable'}</dd></div>
        <div><dt>Final decision</dt><dd>{review.result?.finalDecision ? label(review.result.finalDecision) : 'Pending'}</dd></div>
        <div><dt>Autonomy mode</dt><dd>{modeLabels[review.input.autonomyMode] ?? 'Unavailable'}</dd></div>
      </dl>
      {review.result?.reasonCodes.length ? <p>Reasons · {review.result.reasonCodes.map(label).join(', ')}</p> : null}
      {review.failureStage && <p className="error">Review stopped at {agentLabels[review.failureStage] ?? review.failureStage}.</p>}
      {review.humanDecision && (
        <div className="decision-note">
          <strong>Decision by {review.humanDecision.reviewerId}</strong>
          <p>{review.humanDecision.rationale}</p>
        </div>
      )}
      <div className="history">
        <h3>Agent attempts</h3>
        {review.attempts.length === 0 && <p>No attempts recorded.</p>}
        {review.attempts.map((attempt) => (
          <details key={`${attempt.agent}-${attempt.attemptNumber}`}>
            <summary>
              <span>{agentLabels[attempt.agent] ?? label(attempt.agent)} <small>Attempt {attempt.attemptNumber}</small></span>
              <span className="badge" data-status={attempt.status}>{label(attempt.status)}</span>
            </summary>
            <div className="attempt-data">
              {Object.entries({ Input: attempt.input, Output: attempt.output, Error: attempt.error })
                .filter(([, value]) => value != null)
                .map(([name, value]) => <div key={name}><h4>{name}</h4><pre>{JSON.stringify(value, null, 2)}</pre></div>)}
            </div>
          </details>
        ))}
      </div>
      {canDecide && (
        <form className="decision-form" onSubmit={submit}>
          <h3>Record a human decision</h3>
          <fieldset disabled={busy}>
            <label>Reviewer ID<input name="reviewerId" required maxLength={100} /></label>
            <label>Decision<select name="decision" required defaultValue="">
              <option value="" disabled>Select a decision</option>
              <option value="APPROVE">Approve</option>
              <option value="REJECT">Reject</option>
            </select></label>
            <label className="rationale">Rationale<textarea name="rationale" required maxLength={1000} rows={3} /></label>
            <button type="submit">Submit decision</button>
          </fieldset>
        </form>
      )}
    </section>
  )
}

function App() {
  const [cases, setCases] = useState<OnboardingCase[] | null>(null)
  const [caseError, setCaseError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [caseId, setCaseId] = useState<number>()
  const [mode, setMode] = useState<AutonomyMode>('HUMAN_APPROVAL_REQUIRED')
  const [reviewId, setReviewId] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const selected = cases?.find((item) => item.id === caseId) ?? cases?.[0]

  useEffect(() => {
    const controller = new AbortController()
    api.listCases(controller.signal).then(setCases).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setCaseError(reason instanceof Error ? reason.message : 'Failed to load cases')
      }
    })
    return () => controller.abort()
  }, [loadAttempt])

  async function runAction(message: string, action: () => Promise<Review>) {
    setError('')
    setBusy(message)
    try {
      const nextReview = await action()
      setReview(nextReview)
      setReviewId(String(nextReview.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Review request failed')
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <header className="topbar"><div className="shell"><span className="mark" aria-hidden="true">✓</span>Onboarding Case Reviewer</div></header>
      <main className="shell">
        <h1>Case reviews</h1>
        <div className="workspace">
          <aside className="panel">
            <form onSubmit={(event) => {
              event.preventDefault()
              if (selected) void runAction('Running review…', () => api.createReview(selected.id, mode))
            }}>
              <fieldset disabled={Boolean(busy)}>
                <legend>Synthetic cases</legend>
                {!cases && !caseError && <p role="status">Loading cases…</p>}
                {caseError && <div>
                  <p className="error" role="alert">{caseError}</p>
                  <button type="button" className="secondary" onClick={() => {
                    setCaseError('')
                    setLoadAttempt((attempt) => attempt + 1)
                  }}>Retry cases</button>
                </div>}
                {cases?.length === 0 && <p>No synthetic cases available.</p>}
                <div className="case-list">
                  {cases?.map((item) => (
                    <label className="case-option" key={item.id}>
                      <input type="radio" name="case" checked={selected?.id === item.id}
                        onChange={() => setCaseId(item.id)} />
                      <span><strong>{caseLabels[item.fixtureKey] ?? label(item.fixtureKey)}</strong>
                        <small>{item.payload.applicant.fullName}</small></span>
                    </label>
                  ))}
                </div>
                <label>Autonomy mode
                  <select value={mode} onChange={(event) => setMode(event.target.value as AutonomyMode)}>
                    <option value="HUMAN_APPROVAL_REQUIRED">{modeLabels.HUMAN_APPROVAL_REQUIRED}</option>
                    <option value="HUMAN_REVIEW_ONLY_ON_EXCEPTION">{modeLabels.HUMAN_REVIEW_ONLY_ON_EXCEPTION}</option>
                  </select>
                </label>
                <button type="submit" disabled={!selected}>Run review</button>
              </fieldset>
            </form>
          </aside>
          <div className="review-column">
            <form className="panel lookup" onSubmit={(event) => {
              event.preventDefault()
              void runAction('Loading review…', () => api.getReview(reviewId.trim()))
            }}>
              <label>Review ID<input value={reviewId} onChange={(event) => setReviewId(event.target.value)}
                inputMode="numeric" pattern="[1-9][0-9]*" placeholder="Enter an ID" required disabled={Boolean(busy)} /></label>
              <button className="secondary" type="submit" disabled={Boolean(busy)}>Load review</button>
            </form>
            {busy && <p role="status">{busy}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {review ? <ReviewDetails key={review.id} review={review} busy={Boolean(busy)}
              onDecision={(decision) => void runAction('Saving decision…', () => api.submitDecision(review.id, decision))} />
              : <section className="panel empty"><h2>Review details</h2><p>Run a case or load an existing review by ID.</p></section>}
          </div>
        </div>
      </main>
    </>
  )
}

export default App
