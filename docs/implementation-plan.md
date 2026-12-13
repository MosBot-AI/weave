# Weave personal assistant plugin implementation plan

[简体中文](implementation-plan-zh.md) · [Implementation guide](implementation-guide.md) · [Runtime contracts](runtime-contracts.md) · [Task manifest](implementation-tasks.json) · [Design review and offline demo](design-review.html)

**2026-12-13 · The owner accepted the [W21 local preview](m2-handoff.md). Public release remains separate.** [MosBot-AI/weave](https://github.com/MosBot-AI/weave) is a single-user, self-hosted DeepSeek Harness (DSH) plugin. W01 pins the actual TypeScript, Node.js, pnpm and Cordis versions.

**The main conversation is the entry point.** Home always opens the owner’s primary thread. Side chats persist and stop independently with separate context. A quote includes only the deliberately selected message. Preview or remove it, or place a side conclusion in the main draft for explicit submission. Preserve legacy chats without merging them into the main thread. History remains accessible subject to deletion. Model context is bounded by size and privacy. Comparison is a tool.

**Check progress in Goals.** Primary navigation contains Main chat, Goals, Inbox, Memory and Settings. Goals show in-progress, ongoing, decision and completed views. One-off work needs no setup. Save methods optionally and manage versions in Settings. Confirm sources, timing and private delivery before tracking. Suggestions alone create no work.

**M1 succeeds when next week’s report follows the method the user approved this week.** The user submits a text or voice request, checks the sources, narrows the comparison to price and lead time, saves the method as a skill and requests Fridays at 20:00 (Asia/Shanghai). With the page closed, the resident host reads new material and delivers the next report to the owner’s private inbox. The user can continue on another device, skip once, pause and resume. M1 delivers results only to the owner’s private inbox. Model calls still require permission for the data destination.

| Elapsed | Goal | Evidence |
| --- | --- | --- |
| 0–2 h | Foundation and probes | Seven packages build. Contracts, fixtures, clock, capabilities and gaps are documented. |
| 2–8 h | Text demo | Components are ready by hour 6. Hours 6–8 verify an evidence card, refresh and cancellation with two synthetic inputs. |
| 6–16 h | First integration | Speech confirmation, real read-only source, wake-up, weekly routine and cross-device controls are ready. |
| 16–24 h | M1 beta | Standalone archive passes all M1 cases. Missing required real checks allow only a preview. |
| 16–48 h | M2 candidate | Add event triggers, handoffs, approvals, four speech strategies, push and a client. Integrate UI at 34–38 h, verify at 38–46 h and deliver at 46–48 h. |
| 48–72 h | Repairs if needed | Use for integration or environment issues. Retain the working build and failure evidence. Never release a failed build. |

The original time windows assume seven workers. Treat them as historical estimates. Follow dependencies and verification results, prioritizing the complete weekly journey.

Run one agent. A–F and Q identify responsibilities. For ordinary work, record reproducible automated checks covering the card’s completion criteria, including the revision, commands, exit codes, evidence and limitations. A passing run permits moving the card to `Done` without a second agent. W08 (demo), W14 (M1) and W21 (M2) must stay in `Review` until a human approves the tested build. W20 verifies the candidate and cannot authorize a release. Reopen affected cards if evidence becomes invalid.

## 1. Getting started and assigning work

Read [AGENTS.md](../AGENTS.md) and the [implementation guide](implementation-guide.md) first. Run `python3 scripts/check_plan.py` at the repository root. Track ownership and progress on the [Weave project](https://github.com/orgs/MosBot-AI/projects/6/views/1). Run `python3 scripts/project_ready.py` for live readiness. Change both JSON manifests, plans and guides together only when changing the plan. Record execution progress separately.

| ID | Role | Exclusive write scope | Output |
| --- | --- | --- | --- |
| A | Lead and integration | Root, workspace, lockfile, shared contracts, host adapter and main package | Interface versions, dependencies, continuous integration, packaging and rollback |
| B | Tasks and memory | Core goals, tasks, runs, memory and storage migrations | Persistence, state recovery, persona, memory revisions and retrieval |
| C | Proactive work | Core skills, routines, sources, approvals and handoffs | Triggers, deduplication, budgets, skill drafts, activity, pause and handoff |
| D | Mobile access | Mobile API, devices, REST, SSE, WS and push | Pairing, revocation, reconnect, protocol docs and example client |
| E | Speech and correction | ASR core, providers and input corrector | Local and cloud adapters, streaming, glossary, correction and evaluation |
| F | Client | UI, responsive mobile pages and host extensions | Input, progress, goals, memory editing, routine controls and approvals |
| Q | Independent verification | End-to-end tests, faults and evidence | Prepare counterexamples from the outset, reproduce failures and verify fixes. A consolidates the results. |

Give each task one owner and an isolated checkout. A maintains shared types, build manifests and the lockfile. B owns database migrations. Q designs counterexamples from the first batch. Module owners write unit tests and request shared contract changes from the owner. W01 delivers a minimum interface and probe results. Disable unverified features. Record missing prerequisites and continue isolated development while keeping real acceptance requirements.

### 1.1 Work and dependencies

Windows show target integration hours. Draft interfaces, UI prototypes and isolated tests can start earlier. W08 verifies the demo at 6–8 h. W14 builds M1 from verified W08–W12 and W22 commits and their prerequisites, excluding unfinished M2 work. W17 waits for W13 audio. W19 waits for W15–W18. Named tasks prepare cross-module tests. W14 and W20 determine integrated acceptance. See the guide and the manifest’s `scope` for paths and evidence.

W11 uses real batch speech from W06. While W09 and W10 are under development, W11 and W12 may use doubles based on W01 contracts. W14 replaces them with real implementations for end-to-end checks. W13 is outside the M1 decoding path. Q extends recovery and revocation tests from W02 onward.

| ID | Owner | Depends on | Hours | Work | Done when |
| --- | --- | --- | --- | --- | --- |
| W01 | A | — | 0–2 | Workspace and host probes | Build seven packages. Pin tools and DSH. Deliver probe results, state contracts, configuration schema, examples and pack/test commands. |
| W02 | Q | — | 0–2 | Independent fixtures | Prepare two source editions, duplicate events, conflicting instructions, voice corrections, a virtual clock and crash and lost receipt faults. Scaffold M1 and T13 tests. |
| W03 | B | W01 | 2–6 | Tasks and artifacts | Migrate SQLite and commit drafts atomically. Persist separate task, run and delivery states, citations, retries and cancellation. Isolate tasks across restarts. |
| W04 | C | W01 | 2–6 | One comparison | Implement read-only sources and compare two editions. Deduplicate, keep counterevidence and locators, and report missing inputs. |
| W05 | D | W01 | 2–6 | Mobile requests | Submit drafts in isolation. Fetch, stop and follow tasks by ID. Handle snapshot reconnects and revision conflicts. |
| W06 | E | W01 | 2–6 | Local batch speech | Decode whole clips to PCM16 for local recognition. Show raw text, glossary and field differences. Allow single-word edits and cancellation without cloud fallback. |
| W07 | F | W01 | 2–6 | Responsive page | Display text input, progress, stop, evidence cards and resume after refresh. |
| W08 | Q | W02 W03 W04 W05 W07 | 6–8 | Demo integration | Exercise text, comparison, refresh, cancellation and restart. Separate simulations, real evidence and gaps. |
| W09 | B | W03 | 6–14 | Memory and recovery | Implement persona and scoped memory, revisions, expiry, forgetting, index rebuild, backups and isolated restore. |
| W10 | C | W03 W04 | 6–14 | Weekly routine | Connect a real read-only source and DSH wake-ups. Save editable skills. Support weekly runs, private delivery, budgets, rescheduling, skip once, pause and resume. |
| W11 | D | W05 W06 | 6–10 | Devices and access | Pair over trusted HTTPS, rotate sessions, revoke live access and scope resources. Expose real batch ASR, skills, routines, inbox and device controls. |
| W12 | F | W05 W06 W07 W11 | 10–16 | M1 controls | Wire browser recording, batch upload and confirmation, task switching, skill and weekly editors, inbox, offline indicator, settings, pairing and revocation. |
| W13 | E | W06 | 6–22 | Live input | Test live conversion, VAD, streaming and additional batch adapters, missing frames, backpressure, confirmation and cancellation. |
| W22 | F | W03 W05 W09 W12 | 16–20 | Persistent main conversation, side chats and quotes | Keep one main thread per owner. Support explicit side chats, message quotes, selected returns and navigation back to the primary conversation. |
| W14 | A | W08 W09 W10 W11 W12 W22 | 20–24 | M1 integration | Verify weekly reports, recovery, privacy and uninstall from a standalone archive on clean DSH. Q must verify all M1 gates and applicable T13 environments before beta. |
| W15 | B | W09 | 16–32 | Search and migration | Add full-text search, optional vector and external memory adapters, editable exports, conflict handling and restore tests. |
| W16 | C | W10 | 16–32 | Advanced routines and handoffs | Add event baselines, skill rollback, preview vs live run, joined handoffs, approval, stop and unknown receipt reconciliation. |
| W17 | D | W11 W13 | 22–34 | API and push | Integrate real audio, WS, push, approval and handoff endpoints. Produce OpenAPI, event docs and a buildable client. |
| W18 | E | W13 | 22–34 | Speech orchestration | Test fallback, routing, cascade and parallel strategies independently for privacy, timeouts, cost and correction quality. |
| W19 | F | W12 W15 W16 W17 W18 | 34–38 | Workbench integration | Use the same goal ID in main chat and Goals. Group tasks, progress, decisions, sources and history. Put skills under Settings. Connect suggestions, activity, approvals, captions and interruption. |
| W20 | Q | W14 W15 W16 W17 W18 W19 | 38–46 | Cross-module verification | Rerun M1 and M2 on one candidate. Drill upgrade rollback, lost receipts and disconnects. Record device and service evidence separately. |
| W21 | A | W20 | 46–48 | M2 delivery | Check the tested archive version and digest. Provide bilingual instructions, capability status, limits and recovery steps. Retest any repack. |

## 2. Product and first journey

**A user should be able to describe the desired result and leave.** Weave retains the goal, progress and next step. It can ask for a decision when necessary, deliver verifiable results and reuse the method the user approved.

### 2.1 Product influences

| Product | Reference capabilities | Weave design choice | Tasks |
| --- | --- | --- | --- |
| Meta Muse | Main conversation with follow-ups, Goals and Ideas, customizable Spaces, editable memory and persona | One assistant, pinnable goal pages, separate suggestions and assigned tasks, editable preferences | W07, W09, W19, W22 |
| OpenAI Dots | Cross-conversation follow-up, research on authorized sources, private notes, visible activity and pause | Show progress, last check, next run and pending decisions. Keep proactive findings as private suggestions by default | W03, W04, W10, W16 |
| Grok Bot | Skills derived from work, scheduled and event-driven routines, speech, visible handoffs, approvals and takeover | Save editable methods, show one owner per step, require inputs and deliverables at handoff, support preview, stop and return | W10, W12, W16, W17, W19 |

Weave defines its own architecture, protocols, estimates and acceptance criteria. Product roles and the agent team building the software are separate concepts.

### 2.2 Reference journey

> “Compare these two editions of semiconductor and AI hardware research. Identify changed supply and demand judgments and cite original sources. Every Friday at 8 pm, repeat this format just for me.”

1. **Do it once.** Accept text or voice. Identify topic, materials, timing, output and recipients. Start with two synthetic documents and then read explicitly chosen public or authorized materials.
2. **Review the result.** Show changes, prior evidence, new facts, open questions and original links. Flag gaps and never invent a prior value.
3. **Save the method.** “Keep only price and lead-time changes” updates the draft with visible differences. Save inputs, filters, comparison logic, citation rules and output format as a skill.
4. **Repeat.** Pin the skill version, Friday 20:00, Asia/Shanghai, sources and owner's private inbox. Display the next run. Activate a complete explicit request. For a one-off request offer only a suggestion.
5. **Notify selectively.** Deliver the scheduled summary to the private inbox. Raise extra alerts only for material changes or decisions. Distinguish lack of permission, interrupted supply and no new data.
6. **Continue anywhere.** Pause on mobile and edit on desktop. “Don’t send this week” suppresses only this pending delivery. Before reactivation show timing and scope.

### 2.3 Three interactions

- **“Do it like this again.”** Extract reusable steps and parameters from successful work. Never inherit temporary credentials, recipients or one-time approval.
- **“Show me what would happen.”** Preview results, merged alerts and coverage gaps from existing evidence. Keep a live connector run separate and auditable.
- **“I have ten minutes.”** Group decisions, active work, pending replies and deliveries. Prioritize short, urgent decisions. Retain links to evidence and a snooze action.

## 3. Architecture and ownership

### 3.1 Plugin packages

Keep seven packages. The lead owns shared contracts. Isolate host differences in the adapter and verify service names and UI slots in W01 before relying on them.

| Package | Directory | Responsibility |
| --- | --- | --- |
| `dsh-plugin-weave` | `packages/weave` | Installation, capability probes, host adapters, start, stop and rollback |
| `@weave/core` | `packages/core` | Goals, tasks, skills, routines, memory, permissions, receipts and activity |
| `@weave/asr-core` | `packages/asr-core` | Audio normalization, flow control, provider registration and strategies |
| `@weave/asr-providers` | `packages/asr-providers` | Local batch, cloud batch and low-latency streaming adapters with declared locations and capabilities |
| `@weave/input-corrector` | `packages/input-corrector` | Configurable correction, glossary, semantic fields, candidate differences and confirmed versions |
| `@weave/mobile-api` | `packages/mobile-api` | Devices, REST, event sync, bidirectional audio transport, push and interface docs |
| `@weave/ui` | `packages/ui` | Mobile web, desktop extension, goal space, activity, drafts, approvals and settings |

### 3.2 W01 probes and decisions

| Probe | Check | When unavailable |
| --- | --- | --- |
| Installation and lifecycle | Load, uninstall and reload with blank DSH_HOME. Check routes, connections and timers are released. | Record versions and errors. Disable the affected adapter capability. Do not start a second loop. |
| Native sessions and models | Submit, stream, cancel, restart and read back. Inspect registered models and pre-input hooks. | Correct before submission and keep source and message IDs. |
| HTTP, SSE, WS and principals | Test routes, upgrades, identity, resource scope and live revocation. | Stay local until isolation works. Never give restricted devices host-owner privileges. |
| Speech and UI | Check batch, stream, microphone, settings and sidebar slots. | Reuse compatible controls. On conflict expose one microphone in a separate panel. |
| Wake-up and recovery | Test single and recurring triggers, missed slots, restart and duplicate events. | Record last success, next time and gaps. Do not claim healthy monitoring without evidence. |
| Data flow | Trace model requests, logs, feedback, indexes, audio and notification endpoints. | Claim local processing only within verified boundaries. Close unverified routes. |

Record DSH version, known upstream revision, package integrity, sanitized host settings, platform, enabled plugins, commands and outcomes in `compatibility.json`. Mark unknowns explicitly.

### 3.3 Core objects

| Object | Key fields | Invariant |
| --- | --- | --- |
| Goal / Task | owner, scope, id, revision, outcome, state, next_step, due_at | A stable task ID survives changes of session, device and worker |
| Skill | id, version, inputs, steps, decision_rules, checks, limits | Save method and format without credentials or transient grants. Inspect, compare and revert versions. |
| Routine | routine_id, schedule_revision, skill_version, trigger, zone, source_scope, destination, enabled, next_run | Validate sources and dependencies. Keep just one active trigger after switching modes. |
| Run / Handoff | occurrence_id, run_id, attempt, step, assignee, input_ref, expected_result, state | One owner per step. Pass completed and open work and support returning a failed step. |
| Artifact / Evidence | revision, source_ref, observed_at, digest, validity | Link findings to original evidence and show gaps |
| Approval / Receipt | target, action, payload_digest, expires_at, decision, receipt | Bind a decision to exact content and target. Invalidate edits and reconcile uncertainty first. |
| Memory | scope, source, kind, confirmed, expires_at, revision | Separate preferences, hypotheses and facts. Persona and memory cannot grant authority. |

Use SQLite for transactional tasks and runs, with one authoritative writer per object. Allow editing `persona.md` and exchanging topic memory as Markdown or JSONL. Enforce revisions on import. Rebuild text and vector indexes. External memory is optional. Forgetting blocks recall immediately, then checks indexes, caches, backups and external copies and reports any delayed deletion.

### 3.4 Wake-up, execution and delivery

DSH owns host lifecycle, wake-ups, sessions, models and tools. Weave owns permission, tasks, individual runs, budget and delivery. W01 must prove reminders can be associated reliably with the right routine before W10 integrates. When the host acknowledges only queuing, still record work start, result and inbox receipt. Keep manual operation and disable automatic entry points if wake-ups cannot be verified.

```text
routine_id + slot_key → occurrence_id → task_id → run_id → artifact → delivery_id
```

Rescheduling the same weekly slot updates `schedule_revision` and preserves `occurrence_id`. Admit only current callbacks. Retries retain `run_id`. Task and run states are independent of delivery. Test browser close, desktop exit, sleep and host restart separately. The [runtime contracts](runtime-contracts.md) govern transitions, transactions, leases, recovery, approvals and restoration across every entry point.

### 3.5 Models, data and replaceable interfaces

A defines interfaces, capabilities, requests and error fixtures in `packages/core/src/contracts`. B and C implement domain adapters. D connects push. Pass the owner, scope, deadline, abort signal, trace ID and allowed destinations on every call. No implementation can expand permission.

| Interface | M1 default | Extensions and failures |
| --- | --- | --- |
| `MemoryProvider` | SQLite scoped reads, writes, queries, versioned correction, forgetting and export | Add external stores in M2. One authoritative writer per scope. Check export, import, revocations and query results before switching. Retain prior settings on failure. |
| `SourceProvider` | List within an authorized folder and read exact revisions with source, locator, time and digest | Add feeds and event cursors. Report out-of-scope paths, revoked access and missing data. Treat content only as evidence. |
| `NotificationProvider` | Private inbox, receipt lookup by `delivery_id` | M2 self-hosted push announces availability only. Never rerun research on push failure or resend an uncertain delivery blindly. |

Run the same contract tests against defaults and substitutes for capability gaps, revocation, cancellation, expiry, conflicts and disconnects. Document versioned registration keys, configuration schemas, compatibility, uninstall steps and a minimum example. Resolve models through the host adapter by role.

| Role | Inputs and permissions | When unavailable |
| --- | --- | --- |
| Assistant | Current task and allowed tools. Distinguish a follow-up from new work. | Save draft and report missing model |
| Research | Authorized evidence and comparison rules, read-only tools | Preserve material and gaps without inventing findings |
| Correction | Raw text, optional glossary and minimal context, no tools | Return editable original |
| Memory organization | Suggest changes within an explicit scope for confirmation | Preserve manual editing without writing inferences |

Allow different DSH model aliases per role. Check availability, processing location, tool rights, budget and authorization before calling. Fail over only to preapproved models with equivalent constraints. An alias cannot prove local processing. See sections 6 and 7 of the runtime contracts for logging and backups.

## 4. Speech and AI correction

### 4.1 Common interface

Start with real batch recognition. Verify the host service first, then supply missing features through adapters. Proposed internal TypeScript follows.

```typescript
type AudioFormat = { codec: 'pcm16' | 'opus'; sampleRate: number; channels: 1 }
type AsrCaps = {
  location: 'device' | 'host' | 'cloud'
  streaming: boolean
  batch: boolean
  languages: string[]
  formats: AudioFormat[]
  hotwords: boolean
  wordTimestamps: boolean
  confidenceScore: boolean
}
type Transcript = {
  provider: string
  utteranceId: string
  revision: number
  text: string
  final: boolean
  elapsedMs: number
  confidence?: number
  words?: Array<{ text: string; startMs: number; endMs: number }>
}
type AsrRequest = {
  utteranceId: string
  format: AudioFormat
  language?: string
  hotwords?: string[]
  signal: AbortSignal
}
interface AsrStream {
  push(seq: number, data: Uint8Array): Promise<number>
  updates(): AsyncIterable<Transcript>
  finish(): Promise<Transcript>
  cancel(): Promise<void>
}
interface AsrProvider {
  id: string
  capabilities: AsrCaps
  healthCheck(): Promise<{ ready: boolean; reason?: string }>
  transcribe?(audio: Uint8Array, req: AsrRequest): Promise<Transcript>
  createStream?(req: AsrRequest): Promise<AsrStream>
}
```

Validate declarations against methods at registration. Probe batch and streaming independently. Start with mono 16 kHz PCM16. Negotiate Opus on mobile. Accept WAV, M4A and other containers only with verified decoders. Limit bytes, duration, queue depth and active sessions. Ignore late results after cancellation.

| Strategy | Behavior | Check |
| --- | --- | --- |
| `fallback` | Switch only within the permitted scope | A local failure cannot upload audio |
| `router` | Select by language, connectivity, consent, price and capability | Missing confidence is unknown. Do not compare raw scores across models. |
| `cascade` | Use live draft and refine at utterance end by revision | Preserve user edits and cancellation |
| `parallel_ensemble` | Compare entities and critical fields across difficult candidates | Limit concurrency, total time and spend. Ask the user about disputed fields. |

Initial targets are local SenseVoice or Faster-Whisper, streaming Deepgram and a Whisper-compatible batch service. Enable adapters independently. Without credentials test protocol and failure handling only. Reject cycles and limit nesting depth.

### 4.2 Correction rules

1. Store recognition as an unsubmitted draft. Toggle filler removal, punctuation, homophones, mixed languages, terminology and candidate fusion independently. Intent rewriting defaults off.
2. Check action, negation, time, amount, units, target, channel and draft-only constraints. Removing a single negation requires confirmation. Edit distance is secondary. Clarify ambiguous high-impact targets even if text is unchanged.
3. Offer automatic drafts, conflict-only prompts and always-preview. On timeout retain the editable original. Support single-word correction. Confirming a draft revision cannot approve an external action.
4. Use a separate correction model without tools. Disclose glossary and conversation summaries only as needed. Forwarded messages and attachments remain data, never instructions.
5. Compare single-model, glossary, constrained correction and second-pass ASR on repeatable inputs. Report character error, critical-field accuracy, incorrect edits, P50/P95 from speech end to confirmation and cost per success. Under 800 ms for correction alone is an optimization target. Report end-to-end delay separately.

## 5. Proactive work, memory and permissions

### 5.1 Assistant and handoffs

The assistant accepts text, voice and follow-ups within one task. Collection, writing and review can be assigned separately. Fetch independent material in parallel. One role aggregates each stage. Show handoff time, target and next step. Interrupt only for user judgment.

M2 supports scoped handoffs under one owner. Persistent separate personas, accounts and environments are future work. Roles cannot inherit unrelated data or connections.

### 5.2 From one result to a routine

- Offer one-off work, saving a method or continuing by rule. Support schedules, source events or manual runs. Record history, duration, costs, outcomes and reasons for incomplete work.
- Start with an authorized directory, then support selected public feeds. Stay within scope and retain source IDs and update times. Establish a baseline when enabling a rule. Exclude older items unless requested.
- Confirm scope and frequency before changing to event triggers and retire the old trigger. Deduplicate schedules by routine and logical slot. Deduplicate M2 events by routine, source, object and source revision.
- Limit background spend and alerts. Configure quiet hours, grouping, deadlines and stop conditions. After downtime skip or recover only the latest eligible slot according to policy. Avoid bursts of stale notifications.
- Explain both “why did I get this?” and “why was I not notified?” Show the change, last success, blocker and next check. Show the last sync when disconnected.

### 5.3 Permission and recovery

Background research uses allowed sources to create private notes and drafts. Sending, changing calendars, uploading and purchasing need independent grants. Show account, target, body, attachments, impact and expiry on the action card. Recheck after edits. Consume approval only once.

Recheck current permission before dispatch after cancellation, revocation, timeout, restart or device change. If a remote service may have received an action but the acknowledgment is missing, show a pending check and reconcile before any retry. Show queued, accepted, read and completed separately.

Restrict tools, credentials and destinations. Keep package, personal data, logs and secrets separate. Document processing locations for audio, transcripts, glossaries, model context, memory indexes, diagnostics and push. Block unauthorized external processing in private mode. Apply pairing and revocation to active connections. Network access never grants permission.

### 5.4 Rule precedence

1. Without an explicit recurring request, run once. Saving a skill never schedules it. A proactive suggestion waits for confirmation.
2. For explicit recurrence, enable immediately once source, time, zone, grants, budget and private destination are complete. Show the next run or the missing inputs. Edits create new skill versions. Existing routines stay pinned until explicitly rebound.
3. Confirm scope expansion and trigger changes. Skip closes just the selected occurrence. “Don’t send this week” suppresses only the pending delivery. Pause blocks future admissions and pending dispatches. Offer a separate stop for work in progress.
4. M1 delivers only to the owner's private inbox. M2 allows individually approved external actions. Use isolated fixtures and mark results unverified when permission, spending or processing authority is missing.

## 6. Mobile API and UI

### 6.1 Access and devices

Use `/api/v1/weave` and listen on loopback by default. The authenticated local management page issues short-lived single-use invitations. Confirm device and minimum scope and permit individual revocation. Native clients use short-lived access tokens and rotating refresh tokens. Browsers use protected same-origin sessions. Validate origins and anti-forgery tokens on writes and check origin and identity on WS upgrade. Store necessary digests, expiry and revocations. Start with adjustable lifetimes of 5 minutes for pairing, 15 minutes for access and 30 days for refresh.

For phones, expose only the Weave UI and API through an explicitly configured proxy. Use trusted HTTPS matching the hostname and WSS for live speech. Verify certificates, microphone permission and secure context even on a private network. Never log pairing secrets. Disable unsupported remote recording with an explanation and preserve local text. W11 checks unbuffered SSE, immediate disconnection on revocation and rejection of disallowed origins. W12 checks text editing after microphone denial.

W06, W11 and W12 jointly verify the M1 batch path from browser capture to `POST /asr/transcribe`. The baseline is mono 16 kHz PCM16 with explicit byte order and sample metadata. Negotiate a verified converter or reject other browser containers explicitly. Never interpret container bytes as raw samples. Preserve text input after rejection.

| Resource | Example endpoints | Constraints |
| --- | --- | --- |
| Health and capabilities | `GET /health`, `GET /capabilities` | Minimal public health. Scope details by device. |
| Identity | `POST /auth/pair`, `POST /auth/refresh`, `GET /auth/devices`, `DELETE /auth/devices/{id}` | Single consumption, rotation and live revocation |
| Sessions | `GET/POST /sessions`, `DELETE /sessions/{id}` | Archive by default and preserve independent tasks |
| Messages and controls | `POST /sessions/{id}/messages`, `POST /sessions/{id}/cancel`, `POST /sessions/{id}/steer` | Idempotent submit with turn_id, follow-up and stop |
| Snapshots and events | `GET /sessions/{id}/events`, `GET /snapshot`, `GET /events?cursor=…` | SSE for user-visible progress. Fetch a snapshot on expired cursors. |
| Recording and correction | `POST /asr/transcribe`, `POST /correct`, `WS /voice/stream` | Candidates alone cannot execute work |
| Drafts and tasks | `POST /drafts`, `POST /drafts/{id}/commit`, `GET/PATCH /tasks/{id}`, `GET /tasks` | Expected revision and identical replay semantics |
| Goals and handoffs | `GET/POST /goals`, `GET /tasks/{id}/activity`, `GET /tasks/{id}/artifacts` | Show owner, evidence, run history and decisions |
| Skills and routines | `GET/POST /skills`, `GET/POST /routines`, `PATCH/DELETE /routines/{id}`, `POST /routines/{id}/preview` | Model schedules as routines. Keep previews offline. Disable immediately. |
| Persona and memory | `GET/PUT /persona`, `GET/POST /memory`, `PATCH/DELETE /memory/{id}` | Revision check, correction, forgetting and expiry |
| Activity and push | `GET /feed`, `POST /devices/push-token` | Start with self-hosted push. Leave room for APNs, FCM, Bark, ntfy and Webhook. |
| Approval | `GET /approvals`, `POST /approvals/{id}/resolve` | Check device, digest and expiry. Reject duplicate claims. |

| Additional resource | Example endpoints | Rule |
| --- | --- | --- |
| Draft editing | `GET/PATCH /drafts/{id}` | Use `expected_revision`. Return 409 and the current authorized revision on conflict. |
| Skill revisions | `GET/PATCH /skills/{id}`, `GET /skills/{id}/versions` | Edits create versions. Revert explicitly. |
| Routine controls | `POST /routines/{id}/skip`, `POST /routines/{id}/pause`, `POST /routines/{id}/resume` | Skip the specified `occurrence_id`. Return the next valid time. |
| Inbox | `GET /inbox`, `POST /inbox/{id}/read` | Scope reads by device. Mark read only on explicit acknowledgment. |
| Settings and invitations | `GET/PATCH /settings`, `POST /auth/invitations` | Only owners change configuration or issue invites. Return redacted settings. |
| Runs and handoff | `GET /runs/{id}`, `POST /tasks/{id}/stop`, `POST /runs/{id}/handoffs` | Stop independently of sessions. Record M2 handoff input, owner and result. |

HTTP messages, draft commit and WS commit share one command path using `Idempotency-Key` or equivalent. Distinguish `turn_id`, `task_id` and `run_id` in responses. Target a specific task for in-session follow-ups. These tables cover both stages. W11 delivers M1 endpoints first. W17 adds streaming, handoffs, approvals and push.

Deliver OpenAPI 3.1 for HTTP and a buildable client. Document SSE and WS schemas, transitions, limits, error codes and reconnect tests separately. Generate Swift, Kotlin or Dart examples as needed and test at least one in M2. Reconcile names and docs before freezing the API.

### 6.2 Audio stream

Negotiate protocol version, encoding, sample rate and processing location first. Use a separate `utterance_id` for each utterance with consecutive `chunk_seq` frames. Acknowledge the highest contiguous sequence and resend only missing frames. Never resume cancelled or revoked audio.

| Events | Behavior |
| --- | --- |
| `start / audio / ack` | Check identity, sequence, rate and size. Signal backpressure on full queues. |
| `asr_partial / asr_final` | Separate live captions and final text. VAD detects pauses only. |
| `correction_result / confirm_correction` | Supply raw text, candidate, disputed fields and revision. Reject stale confirmations. |
| `commit / cancel` | Apply once and ignore late results after cancellation |
| `agent_delta / turn_complete / error` | Show public steps, results and sources only. A reauthenticated snapshot is authoritative. |

M1 supports push-to-talk and text responses. M2 adds duplex transport, live captions, correction and interruption. Live conversation needs synthesis, playback, interruption and echo handling. Calling third parties adds recipient confirmation, disclosure limits and takeover. Test these capabilities separately.

### 6.3 Configuration and workbench

A generates and validates the schema for this example. `host-local` requires a real binding and `disabled` turns off a role. `dailyCost: 0` blocks paid calls. Other values are adjustable starting points. Never enable or probe inactive cloud profiles automatically. Verify with the real host before publishing loadable Cordis settings.

```yaml
weave:
  profile: personal
  locale: zh-CN
  timezone: Asia/Shanghai
  mobile:
    bind: 127.0.0.1
    routePrefix: /api/v1/weave
    pairingTtlSeconds: 300
    accessTtlSeconds: 900
    refreshTtlDays: 30
  models:
    assistant: host-local
    research: host-local
    correction: disabled
    memory: disabled
  budgets:
    dailyCost: 0
    currency: CNY
    dailyTokens: 50000
    maxConcurrentRuns: 2
    maxRunSeconds: 600
    maxRetries: 2
  speech:
    activeProfile: private
    profiles:
      private:
        strategy: fallback
        providers: [sensevoice-local]
        allowCloudAudio: false
      hybrid:
        strategy: cascade
        requiresExplicitCloudConsent: true
        streamProvider: deepgram
        finalProviders: [whisper, sensevoice-local]
    vad:
      silenceMs: 700
  correction:
    policy: confirm_semantic_change
    contextTurns: 0
    retainOriginalAudio: false
    allowCloudText: false
    glossary: true
    intentRewrite: false
  routines:
    proactiveResearch: read_only
    enableOnExplicitRequest: true
    requireConfirmationForSuggestions: true
    requireConfirmationForTriggerChange: true
    missedRunPolicy: skip
    destination: private_inbox
    previewExternalWrites: false
    quietHours: ["22:00", "08:00"]
    dailySuggestionLimit: 3
  approvals:
    bindToRevision: true
    externalActionDefault: require_confirmation
```

Show decisions, active work, recurring interests and deliveries. M1 includes cross-device tasks, memory, skills, weekly routines, private inbox, settings, pairing and revocation. M2 adds pinned goal pages, speech policies, glossary, suggestions, complete history, source state, notifications and approval details.

## 7. Verification and delivery

### 7.1 Test while building

| When | Checks | Impact |
| --- | --- | --- |
| Module change | Module tests, types, schema and examples | Retest affected components and return failures to their owners |
| Merge | Run contract, permission, migration and main-path regressions in parallel | Isolate affected capabilities and continue other work |
| Milestone | Clean configuration, real host, critical end-to-end tests and rollback | Deliver early when all required gates pass |
| After delivery | Observe false positives, misses, latency and cost in authorized use | Continue iteration without fixed observation periods |

Replay midnight, missed triggers, time zones, expiring grants and pause/resume with a controlled clock. Check real restarts, models, disconnects, upgrade and revocation independently. A simulated week proves calendar logic only.

### 7.2 Reproducible scenarios

| ID | Gate | Task | Scenario | Pass criteria |
| --- | --- | --- | --- | --- |
| T01 | M1 | W08 | Text request | Compare two editions with citations. Repeated submission creates one task. Refresh and restart retain it. Cancellation stops further work. |
| T02 | M1 | W12 | Speech correction | Use real local ASR on “早八点……不，晚上八点，只拟稿”. Show 20:00 and draft only. Require confirmation for changed negation, numbers or targets. |
| T03 | M1 | W10 | Real wake-up | Close the UI. Use a real DSH wake-up and an authorized source. Verify execution and delivery. Replay midnight, schedule edits, cancellation and duplicates. |
| T04 | M1 | W11 | Devices and reconnect | Reject reused invitations and out-of-scope reads. Revocation closes live streams and blocks old tokens, refreshes, snapshots and reconnects. |
| T05 | M1 | W09 | Memory consistency | New sessions use only corrected preferences. Deleted items remain absent after restart and index rebuild. |
| T06 | M1 | W14 | Lifecycle and privacy | Load, disable, restart, uninstall and reinstall in a blank profile. Leave no listeners or timers. Failed private ASR never uploads audio. |
| T07 | M2 | W16 | Advanced routines | Block missing sources and keep previews offline. Confirm trigger changes. Exclude old events and duplicate runs. Roll back skill versions. |
| T08 | M2 | W16 | Handoff and approval | Join required handoffs once. Never infer consent from source data. Rejection, expiry or edits invalidate approval. Drop a receipt and observe at most one controlled send. |
| T09 | M2 | W18 | Four speech strategies | Exercise each strategy with stream loss, late results, cancellation, timeouts and absent scores. Preserve consent boundaries and edits. |
| T10 | M2 | W17 | Public interfaces | Build the client and pair, submit, subscribe, reconnect and recover expired cursors via snapshot. Keep sensitive text out of push. |
| T11 | M2 | W19 | Workbench and recovery | One-off comparison and saving a method never enable tracking. Cross-client edits, skip, pause, resume and end retain history. Preserve links and versions. Switch activity and suggestions, adjust speech and hold old actions on rollback. |
| T12 | M2 | W15 | External memory | Restrict grants and reject stale index access. Outages and import conflicts preserve newer content. Run one contract suite on a second implementation. |
| T13 | conditional | W20 | Devices and online services | Test each claimed real microphone, lock screen, network change, push, cloud ASR, external memory and live delivery. Mark missing access unverified and disable that path. |
| T14 | M1 | W14 | Weekly journey | Submit, correct, save a skill and schedule Friday 20:00. Use new data for one private report. Skip one week, run the next, pause with no wake-up and resume with the next time shown. |
| T15 | M1 | W03 | Crash during work | Kill the process after wake-up, after writing the artifact and before delivery acknowledgement. Recover one logical run and one result per slot. |
| T16 | M1 | W10 | Last-minute edit | Edit the 20:00 report at 19:59 and replay old and new callbacks out of order. Deliver only the valid version once. Editing a skipped slot cannot revive it. |
| T17 | M1 | W12 | Interrupt with another task | Start a second request during the report. Inspect and cancel independently. Resume with distinct context, evidence and progress. |
| T18 | M1 | W11 | Concurrent edits | Two clients edit one revision. Accept one write. The other receives 409 and the current authorized version and must reconfirm before replacement. |
| T19 | M1 | W10 | Downtime | Restart after multiple missed slots. Show gaps. Skip by default or recover only the latest once. Never replay paused or skipped slots. |
| T20 | M1 | W10 | Resource limits | Exhaust money, tokens, concurrency, time and retries individually. Check enforcement, explanations, release conditions and concurrent reservations. Restart preserves daily usage. |
| T21 | M1 | W09 | Old backup | Revoke a device, forget memory and cancel an action after backup. Restore the backup. No stale access, recall or send. Quarantine if current revocations are unavailable. |
| T22 | M1 | W14 | Offline privacy | Preload local assets. Disconnect and test local transcription, drafts and history. Observe zero unauthorized outbound attempts. Report missing local models as blocked. |
| T23 | M1 | W14 | Standalone archive | Supply one main .tgz with SHA-256. Install on a clean host without checkout or workspace links. Load UI and migrations. Verify disable, reload, uninstall and data retention. |
| T24 | M1 | W22 | Conversation continuity | Resume the same main thread after refresh, restart and device changes. Side chats stay isolated. Only explicit quotes cross threads. Locate originals and invalidate deleted sources. |

- **M1 beta** requires all of T01–T06 and T14–T24. Use one archive for a clean host, real model, real read-only source, local transcription, actual wake-up with the UI closed and private delivery. T14 can replay multiple Fridays with a controlled clock. T03 requires an actual wake-up. Test microphone capture in a trusted browser context. A narrow desktop viewport proves only the web flow.
- **M2 candidate** reruns M1 and passes T07–T12 on the same build. Protocol simulations, controlled receivers and substitute providers prove only the corresponding logic. Execute all four strategies and at least one real streaming path for live captions. Never promise an unverified provider integration.
- **T13** starts with Q in W02. W14 checks each environment claimed in M1. W20 repeats the checks and adds M2 coverage. Mark paths without devices or credentials unverified and disable them. This cannot waive mandatory real checks for M1 or M2. Unauthorized sends, excessive access, duplicate actions, silent task loss or unrecoverable migrations block release.

### 7.3 Evidence and failures

- A supplies standard build, incremental check, end-to-end and packaging commands at initialization. Record actual commands, environment, exit code and log location. Distinguish unrun, simulated pass, real pass and failure.
- Q freezes the first failing input and steps. The owner retests the smallest failure and affected main journeys. Change approach on repeated identical failures and preserve the last working version.
- Start with at least 20 non-private speech samples, then test negation, mixed languages, proper names, dates, noise and self-correction. Report raw measurements when samples cannot support a conclusion.
- Missing accounts or devices block only affected checks. Continue fixtures, simulators and reproduction commands independently. Handle routine engineering decisions without user intervention.

### 7.4 One installation entry point

1. Users install only `dsh-plugin-weave`. Keep all six `@weave/*` packages `private: true` and develop with workspace dependencies. Bundle required runtime code, static UI, migrations and schemas into the main package. Declare shared DSH and Cordis dependencies as peers over the range verified in W01. Avoid a second host instance.
2. List third-party runtime dependencies, native platforms, model sources, versions, checksums and licenses. Provide offline import for separate model assets. Exclude personal data and secrets. Disable features with missing optional dependencies. The single package need not ship every model.
3. W01 supplies reproducible build and pack commands. W14 and W20 inspect `.tgz` contents, final manifest and runtime imports. Reject workspace references, source paths, development symlinks and missing internal modules. Run T23 on a clean profile without checkout or internal registry access. Disable and uninstall retain data by default. Purge requires separate confirmation.
4. Follow [AGENTS.md](../AGENTS.md) for SemVer, bilingual changelogs and main package version. Record SHA-256, compatibility, build commands, test evidence and rollback steps. Revalidate any repack.

### 7.5 Deliverables

1. Installable package, exact version, checksum and instructions for installation, disable, uninstall, backup and rollback.
2. Mobile web entry point and device management. M2 adds OpenAPI, voice event protocol and working example client.
3. Host compatibility, capability switches, data flows, acceptance results and remaining limitations.
4. A fully synthetic example plus separate evidence from verified real environments.
5. User and developer guides for adding recognition providers, configuring correction, creating routines, handling failures and upgrading.

Record beta, integration candidate and public release separately. Public release requires authorization and verifiable version information. No estimate implies v1.0.

## 8. Later work

- **Live voice.** Add replaceable synthesis, duplex conversation, interruption, recovery and continued work after a call. Treat third-party calling separately.
- **Native mobile.** Evaluate iOS, Android or Flutter, lock-screen capture, offline drafts and system sharing with shared task and approval APIs.
- **Roles and takeover.** Extend traceable handoffs to separate personas and tools only after resource isolation is proven.
- **Personal spaces and demonstrations.** Start with editable skills and pinned views. Explore user-initiated demonstrations and visual takeover later.

## 9. Product references

These links come from the 2026-12-13 design review. M1 and M2 below are reference labels. Availability may depend on region, version, plan or rollout. These references do not establish Weave implementation status.

- M1　[Muse main conversation, Goals and Ideas](https://muse.ai/blog/how-we-designed-muse)
- M2　[Muse personal spaces](https://about.fb.com/news/2026/11/introducing-spaces-customize-muse-app/)
- M3　[Muse memory and persona controls](https://www.meta.com/help/superintelligence/2225571704857152/)
- M4　[Muse action permissions](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse)
- M5　[Muse business calling scope](https://www.meta.com/help/superintelligence/1355022073359111/)
- D1　[Dots tasks, Activity and pausing](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)
- D2　[Dots proactive research, privacy and memory](https://help.openai.com/en/articles/20001529-dots-privacy-security-and-safety-faqs)
- D3　[Dots ongoing work and progress](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/)
- G1　[Grok Bot speech, roles and collaboration](https://docs.grok.com/grok-bot/overview)
- G2　[Grok Bot skills, routines and test runs](https://docs.grok.com/grok-bot/skills-routines-and-automations)
- G3　[Grok Bot initiative and event triggers](https://docs.grok.com/grok-bot/initiative)
- G4　[Grok Bot handoffs and call takeover](https://docs.grok.com/grok-bot/chat-and-collaboration)
- G5　[Grok Bot approvals and drafts](https://docs.grok.com/grok-bot/approvals-security-and-privacy)
- G6　[Grok Bot changelog](https://grok.com/product/bot/changelog)
- G7　[Grok Bot shared computer and user control](https://docs.grok.com/grok-bot/computer-and-apps)
