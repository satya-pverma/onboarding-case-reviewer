# Onboarding Case Reviewer

Onboarding Case Reviewer is a technical assignment that demonstrates a supervisor-led review workflow using three synthetic cases. Four deterministic TypeScript agents produce typed findings and a proposed decision. The supervisor validates their outputs, records each attempt in MySQL, and applies an autonomy policy to decide whether a simulated approval can be finalized automatically.

## Architecture

| Location | Responsibility |
| --- | --- |
| [`client/`](client/) | React, TypeScript, and Vite interface for selecting cases, running reviews, inspecting attempts, and recording human decisions. |
| [`backend/src/http/`](backend/src/http/) | Express review routes and Zod request validation. |
| [`backend/src/agents/`](backend/src/agents/) | Deterministic agents and their Zod contracts. Agent logic is independent of HTTP and MySQL. |
| [`backend/src/orchestration/`](backend/src/orchestration/) | Custom supervisor, audit interface, and autonomy policy. Agent and audit dependencies can be injected for testing. |
| [`backend/src/db/`](backend/src/db/) | `mysql2` connection pool and repositories for cases, review runs, attempts, and decisions. |
| [`backend/db/`](backend/db/) | MySQL schema migrations and synthetic fixtures. The migration command runs directly with Node. |

Vitest covers agent behavior, supervisor sequencing, and API behavior. The workflow uses synthetic evidence and makes no LLM calls.

## AI assistance and design decisions

I used OpenAI Codex as a pair programmer to plan milestones, draft the implementation and tests, and verify the backend and client against the synthetic cases.

I chose the following architectural and implementation requirements for the assignment:

- Keep the React and Vite client in `client/` and the Express API, agents, and database code in `backend/`.
- Use four specialized deterministic agents with a custom TypeScript supervisor that runs them sequentially and validates each output with Zod.
- Apply MySQL migrations with a direct Node command and persist agent inputs, outputs, statuses, attempt numbers, and errors for auditability.
- Give the Recommendation Agent responsibility for proposing an outcome. Give the supervisor and autonomy policy responsibility for finalization, and route invalid or failed workflows to `AWAITING_REVIEW` without a final decision.

## Agents

The supervisor invokes the agents in this order.

| Agent | Responsibility |
| --- | --- |
| Document Completeness | Checks for required identity and proof-of-address documents and evaluates expiration against the run's review date. |
| Identity Consistency | Compares applicant and document fields and reports inconsistent or unavailable values. |
| Risk Indicator | Identifies a confirmed synthetic disqualifying flag. |
| Recommendation | Proposes an outcome and reason codes using the three validated findings. A confirmed disqualifier takes precedence over document or identity issues. |

| Synthetic case | Agent recommendation |
| --- | --- |
| Clean case | `APPROVE` |
| Expired proof of address | `MANUAL_REVIEW` |
| Confirmed synthetic disqualifying flag | `REJECT` |

## Execution and state transitions

1. Express validates the case ID and autonomy mode. The supervisor records the case snapshot, UTC review date, and mode on a `RUNNING` review.
2. Before invoking each agent, the supervisor writes a `RUNNING` attempt with its input and attempt number. It awaits the output, validates it with Zod, and persists the outcome before continuing.
3. The audit stores the returned output and any validation details or execution error. Attempt outcomes are `SUCCEEDED`, `INVALID_OUTPUT`, or `FAILED`. Invalid review input and agent failures produce `AWAITING_REVIEW` without a recommendation or final decision, and downstream agents are skipped.
4. After all four attempts succeed, the autonomy policy evaluates the validated findings and the proposal. The repository checks attempt completeness before persisting automatic completion.
5. A reviewer can submit `APPROVE` or `REJECT` for an eligible `AWAITING_REVIEW` run with a valid proposal. MySQL records the decision and transitions the run to `COMPLETED` in one transaction. A guarded update and unique decision record prevent duplicate decisions. Failed or incomplete workflows remain ineligible for a final decision.

| Autonomy mode | Automatic finalization |
| --- | --- |
| `HUMAN_APPROVAL_REQUIRED` | All proposals wait for a human decision. |
| `HUMAN_REVIEW_ONLY_ON_EXCEPTION` | A proposed `APPROVE` with clear findings completes automatically. `MANUAL_REVIEW` and `REJECT` wait for a human decision. |

The current workflow records one attempt per agent. Automated retries are an outstanding assignment requirement. Reviewer IDs are supplied by the request for simulation purposes. If an audit write fails, the supervisor stops and returns an error to the caller. An interrupted run may remain `RUNNING` in MySQL.

## Database

| Table | Data |
| --- | --- |
| `cases` | Synthetic fixture key and JSON evidence payload. |
| `review_runs` | Input snapshot with the API case ID, review date and autonomy mode, run status, recommendation, optional final decision, failure details, and timestamps. |
| `agent_attempts` | Inputs, outputs, statuses, errors, and timestamps keyed by run ID, agent name, and attempt number. |
| `human_decisions` | Reviewer ID, decision, rationale, and timestamp. Each run can have one human decision. |

## Run locally

Use Node.js 22.12 or later in the Node 22 line, npm, and MySQL 8. The following PowerShell commands run from the repository root.

1. Install dependencies.

   ```powershell
   npm.cmd --prefix backend ci
   npm.cmd --prefix client ci
   ```

2. Create a MySQL database and populate `backend/.env` using [the environment template](backend/.env.example). Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` for that database. The backend HTTP port defaults to `3000`.
3. Apply the migrations and verify the connection.

   ```powershell
   node backend/scripts/migrate.cjs
   npm.cmd --prefix backend run db:check
   ```

4. Start the backend and client in separate terminals.

   ```powershell
   npm.cmd --prefix backend run dev
   ```

   ```powershell
   npm.cmd --prefix client run dev
   ```

Open the URL printed by Vite, usually `http://localhost:5173`. Vite proxies `/api` requests to `http://localhost:3000` by default. For a backend on another port, set `API_PROXY_TARGET` in the client terminal before starting Vite. Use the backend origin, for example `http://localhost:3001`.

## HTTP API

| Method and path | Behavior |
| --- | --- |
| `GET /health` | Returns `200` when Express and MySQL are reachable, or `503` if the database check fails. |
| `GET /api/cases` | Lists the seeded synthetic cases. |
| `POST /api/cases/:caseId/reviews` | Accepts an `autonomyMode` field. Returns `201`, a `Location` header, and the saved review. |
| `GET /api/reviews/:reviewId` | Returns the review, its attempt history, and any human decision. |
| `POST /api/reviews/:reviewId/decision` | Accepts `reviewerId`, `decision` (`APPROVE` or `REJECT`), and `rationale`. Returns the completed review or `409` for a review ineligible for a decision. |

## Verification

```powershell
npm.cmd --prefix backend run typecheck
npm.cmd --prefix backend test
npm.cmd --prefix client run lint
npm.cmd --prefix client run build
```
