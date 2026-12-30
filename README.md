# SentinelSwarm

A local reliability-operations console paired with a real checkout and AI patch lab. The default Operations view replays canary, error, latency, data, capacity, security, dependency, cost, correctness, and maintenance signals. The separate checkout lab uses five AI agents to investigate real exceptions and prepare verified source changes for human review.

## Run on your Mac

```sh
npm install
npm run dev
```

Open http://127.0.0.1:3000. The server binds to the loopback interface by default. No database or GitHub account is required. Node.js, npm, and Git must be installed.

The operations replay, storefront, crash capture, ticket history, and document search work without an AI key. To run the local agents, use **AI Key** in the header to enter an OpenAI API key. The key stays in browser memory and is sent to the local server for that run; it is not saved. You can instead set `OPENAI_API_KEY` in `.env.local` using `.env.example` as a template, then restart the server. Do not paste credentials into chat.

1. Select a preset and check out to trigger one of three intentionally seeded bugs.
2. Open Mission Control and run the swarm.
3. Inspect the reproduction, test logs, source diff, and security review.
4. Approve & Merge the draft. The server reruns the tests and typecheck against current main before applying it.
5. Retry the same checkout. Pricing and digital shipping complete successfully; duplicate SKU overflow becomes a handled out-of-stock response.
6. Use Reset Repo to restore the seeded bugs. Existing tickets remain in history.

OpenAI API usage is billed separately from a ChatGPT subscription. AI requests incur provider usage charges. The app enforces three patch attempts and checks the 80,000-token escalation threshold between phases; an individual model/tool loop can exceed the threshold before the next check. A live AI run has not been verified without credentials.

## Agents and verification

The Tech Lead coordinates a read-only Codebase Explorer, Repro Agent, Patch Engineer, and Security Reviewer. Models are routed through direct OpenAI by default; configure `SWARM_MODEL_*` in `.env.local` to change them. The defaults are `openai/gpt-6.3-astra` for all five roles and are shown in the app and `src/lib/swarm/models.ts`. Opt into the legacy Gateway path with `AI_PROVIDER=gateway` and `AI_GATEWAY_API_KEY`; the default OpenAI path does not use Vercel Gateway.

The reproduction gate requires the captured exception type and message in the failing test output. Production edits are limited to TypeScript source; tests, auth, docs, and configuration are protected. Edits after verification invalidate the green result. A separate Git worktree keeps candidate drafts out of the live storefront until approval. Run, reset, and merge operations are serialized within the local server process.

Local testing runs real Vitest and `tsc` in a temporary directory with a reduced environment. **This mode is not a security boundary:** it has the Mac user's filesystem permissions and network access. Use it only with trusted inputs and reviewed generated code. The interface reports this mode as `unrestricted`. Docker and Vercel drivers are experimental; the remote offline runner does not yet provide a real TypeScript typecheck and therefore cannot pass the merge gate when typechecking is required.

Tickets are saved atomically in `.swarm-data/tickets.json`; concurrent writes are serialized. The live checkout repository and draft branches are in `.swarm-data/live-repo`. These are local demo data, excluded from source control. Neon Postgres and remote GitHub draft creation remain optional integrations; neither has been verified in this local setup. In-app approval changes the local checkout repository; it does not merge a remote GitHub PR.

## Checks and commands

```sh
npm run verify       # TypeScript, integration tests, baseline target tests, production build
npm run test:api     # Direct API-handler checks against the unpatched baseline
npm run init:target  # Reset the local target repository to its intentionally buggy baseline
npm run build
npm start            # Production server at http://127.0.0.1:3000
```

The integration tests verify write boundaries, SAST rules, sandbox path confinement, operation locking, merge gates, and all three real crash → candidate branch → approved patch lifecycles. Lifecycle patches in tests are deterministic fixtures, not evidence of an AI-generated fix. The seeded target tests intentionally pass while the three demonstration bugs remain triggerable.

## Deployment status

This version is intended for one local server process. Public deployment needs authentication, durable repository state and run coordination across instances, plus a remote sandbox with real Vitest and TypeScript tooling. Vercel's temporary filesystem does not preserve local patches across instances or cold starts. Keep this app local until those requirements are implemented; do not point your existing website's domain at this project.


## Operations console

The default Operations view has four workspaces:

- **Incident queue:** priority, ownership, affected region, signal correlation, and the next step for each incident. Search and filter by signal type, priority, and state.
- **Service health:** per-service primary metrics, thresholds, regions, and response states.
- **Decision trail:** source events, investigation milestones, evidence references, human decisions, and verification samples.
- **Needs you:** bounded mitigation approvals and specialist handoffs, including the unresolved evidence or failed recovery.

This is an explicit fictional replay, not an attached Prometheus, Sentry, Datadog, or cloud account. Scenario telemetry and hypotheses are fixtures. No monitoring services are contacted, no AI model is called, no page is sent to a person, and no production configuration is changed. The response roles are deterministic policies, not live LLM agents. Model-driven code investigation remains in the real checkout lab.

The replay starts with three incidents. While the Operations console is open, it polls `/api/operations` every three seconds, advances the workflows, and introduces one new signal about every ten seconds. An open matching service/region/condition within ten minutes receives correlated signals instead of a duplicate incident. Closed incidents can recur as new incidents. Pause stops ingestion and progression; resume restarts the phase clock without replaying the paused interval. The replay does not run as an unattended background service.

Use **Inject a signal** to choose any of ten scenarios, or inject an existing scenario again to see correlation. The queue includes:

| Scenario | Response policy |
| --- | --- |
| Checkout canary regression | Ask approval to pause rollout and restore stable traffic |
| Search latency regression | Ask approval to disable a new regional query-planner flag |
| Stale revenue data | Escalate schema mapping and financial backfill to the data owner |
| Notification backlog | Trial bounded capacity increase after approval; failed recovery escalates |
| Privileged-client authentication anomaly | Escalate caller identification and credentials to security |
| Payment-provider timeouts | Ask approval for a bounded standby traffic shift |
| Inference cost anomaly | Ask approval to restore the cache TTL |
| Duplicate settlement records | Escalate to finance; never automatically alter financial records |
| Transient maintenance probe | Suppress after independent recovery evidence |
| Partner webhook errors | Hand credential coordination to the integration owner |

Approval requires an explicit decision in the UI; acknowledgement alone does not authorize a mitigation. The API rejects premature, repeated, or stale approvals. Rejection and escalation stop the response. Approved scenarios move through mitigating and verifying; three passing primary-metric observations are needed before the replay claims recovery. The capacity scenario intentionally fails those checks and proposes a rollback for the owner rather than claiming it has executed one. A real deployment must also implement secondary correctness signals, calibrated observation windows, rollback execution, and durable coordination.

Replay state is saved separately in `.swarm-data/operations.json` using serialized atomic writes. Restarting the replay clears only that history. The store is designed for one local server process; it is not a multi-instance production store. The console retains up to 100 incident records by pruning closed incidents, and bounds repetitive correlation notifications without removing decision events. These bounds are a demo retention policy, not a production audit archive.

Run `npm run verify` for the complete checks. Operations tests cover correlation and recurrence, pause/resume, specialist-only actions, approval rejection and staleness, three-sample recovery, failed mitigation, evidence references, malformed commands, and cross-origin control rejection. Existing checkout lifecycle tests continue to run.


## OpenAI key location

For the local project, create an ignored `.env.local` file in the repository root and set `OPENAI_API_KEY` to your existing key using your editor. `.env.example` documents the configuration without containing secrets. Restart the local server after editing the environment file. You can also enter a session-only OpenAI key in the local app's AI Key dialog. Do not commit, upload, log, or paste a key into chat.

No API key was provisioned or committed by this release. A complete live AI pipeline run still requires a configured account and has not been claimed as verified.

## Public website demo

- Project explainer: https://sridharvanka.me/sentinelswarm
- Interactive demo: https://sridharvanka.me/sentinelswarm/demo
- Source: https://github.com/sridharvanka/sentinelswarm

The hosted site exposes the fictional operations replay only. It advances entirely in the visitor's browser, with session storage and an in-memory fallback. Visitors do not share incidents or decisions. The Next.js proxy blocks every API route on hosted deployments, including checkout execution, model calls, local tickets, resets, knowledge indexing, and merge controls. This remains enforced even if an OpenAI key is accidentally configured in the hosted environment.

`NEXT_PUBLIC_DEMO_MODE=public` selects the public interface; `NEXT_PUBLIC_BASE_PATH=/sentinelswarm/demo` places assets and routes under the website path. A Vercel project route proxies only that prefix to the demo deployment. The explainer is a separate page in the portfolio repository. Local development retains the checkout and code lab.

The public replay is deterministic and does not call OpenAI. The direct OpenAI configuration is for trusted local investigation. Making remote AI or arbitrary code execution available publicly would require a separately designed authentication, rate limiting, durable state, spend control, and sandbox boundary.
