# Weave runtime contracts

[简体中文](runtime-contracts-zh.md) · [Implementation plan](implementation-plan.md)

These are proposed requirements. W01 must check the selected DSH version before promising any host capability. W03 owns durable state, W10 owns scheduling and W16 extends it to events and handoffs. Keep these rules in the shared core so HTTP, voice, the desktop and recovery code make the same decisions.

## 1. Who does what when the user leaves?

**M1** starts with a cited result. The owner can edit and save its method as a versioned skill, schedule it weekly and get the next result in a private Weave inbox. A saved skill carries no credentials or grants. Only an explicit recurring request with complete inputs and current permissions activates a routine immediately. A suggestion stays inactive. M1 allows authorized reads and permitted model calls. It has no outbound delivery to third parties.

**M2** adds event triggers, step handoffs and separately approved external actions. A preview uses existing evidence only, touches no connector and creates no run or delivery. An actual test run has its own identity, permissions and budget.

| Owner | Responsibility | Evidence required |
| --- | --- | --- |
| DSH through the host adapter | Plugin lifecycle, wake requests and access to available sessions, models and tools | Record the host version, registration ID, wake time and observed acknowledgment semantics. An accepted reminder proves only its own stage. |
| Weave core | Validate each wake, create the task, persist progress, enforce policy and publish the result | Trace one wake through `occurrence_id`, `task_id`, `run_id`, artifact and inbox receipt. Record any gap at the stage where it occurs. |
| Client | Submit commands, display the latest authorized snapshot and show the last successful sync | A disconnected client displays stale data with a timestamp. It cannot infer “no changes” from a quiet connection. |

Closing a browser should leave work running while the verified host process remains alive. Test desktop exit independently. A stopped host or sleeping machine has no guaranteed execution. On startup, resume or plugin reload, reconcile registrations and due slots before accepting new work. On disable, stop admission, cancel subscriptions, release leases safely and invalidate pending wakes. Never install a parallel scheduler to hide a missing host capability. If DSH cannot provide a reliable wake path, keep manual work available and mark real scheduling blocked in T03 and T14.

## 2. One user command, one result

- Scope every operation to the authenticated owner, workspace and allowed resources. Bind each draft to a `draft_id` and monotonically increasing `revision`. Speech candidates also carry `utterance_id`. A final transcript, late correction or device reconnect cannot overwrite a newer edit or commit on its own.
- For task creation, draft commit, routine changes and action decisions, use `Idempotency-Key` scoped by owner, operation and target. Include the key, canonical request digest and result IDs in the same transaction as the write. Recheck current access before revealing a replay. An identical retry returns the original IDs even if the revision has advanced. Reject a changed payload under the same key or a stale `expected_revision` on a new request with HTTP 409. Return the current authorized revision for explicit conflict resolution.
- Commit a confirmed draft revision once. Enforce uniqueness on the draft's commit even across different request keys. Create the task, first run and queue record atomically. Return `task_id` and `run_id`. Treat committed drafts as immutable. An intentional repeat needs a new request and a fresh draft. One-time pairing and refresh credentials retain their single-use rules.
- A follow-up names its task. An unrelated request creates a separate task even within the same session. Each recurring occurrence creates its own task under the same goal. A retry keeps `run_id` and increments `attempt`. Archiving a chat never cancels an independent task.

## 3. State transitions

Persist each transition with its expected revision, actor, reason and timestamp. Reject unlisted transitions. The run records execution. The task projects the current run state in the same transaction after confirmation.

| Object | Allowed transitions |
| --- | --- |
| Task intake | `draft → confirmed → queued`. A draft can become `cancelled`. Confirmation and enqueue commit together. A draft revision can change only before confirmation. |
| Task and run | `queued → running`. From `running`, finish as `completed` or enter `waiting_user`, `waiting_approval` or `retry_wait`. Valid input, an approval or a due retry returns the corresponding wait to `queued`. |
| Refusal and expiry | Use `waiting_approval → waiting_user` on denial or expiry. Edits require a new approval. Cancellation ends work. |
| Lost lease | Allow `running → queued` only after lease expiry, fencing the former worker and verifying a safe restart with no unsettled effects. Enter `waiting_user` for receipt reconciliation if effects are uncertain. |
| Intervention | A queued, running or waiting task and run may enter `paused`, `cancelled` or `failed`. Paused work can also be cancelled or failed. Save the previous wait condition. Resume to that wait if unresolved, otherwise to `queued`. Recheck grants and budget. Terminal states are immutable. |
| Delivery | `pending → submitted → delivered → read`. A private inbox insert can go directly from `pending` to `delivered`. Before dispatch, cancellation gives `cancelled`. Definitive refusal gives `failed`. An uncertain submission becomes `unknown`, then `delivered` or `failed` only on evidence. Record `read` only on explicit acknowledgment. |

Completion requires a persisted result and all required steps to be settled. A report can be complete while its delivery is uncertain. For a task whose requested outcome **is** an external action, wait for a verified outcome before completing. Put an unresolved action in `waiting_user` with a receipt check pending. A verified receipt can return it to `queued` for finalization only. Rejection or expiry leaves the action blocked until the user revises or cancels it. Never infer delivery from a host wake or a push notification. In M2, hand off a step atomically with its input, expected output, current owner, deadline and return path. Allow one owner per step. A missing required result blocks finalization.

## 4. One execution per logical slot

1. **Create a slot.** Persist an opaque `occurrence_id` with a unique `(routine_id, slot_key)`. For the M1 weekly rule, use the original local ISO week-year and week number as the slot key. Record its IANA zone, intended wall time and resolved UTC instant. At a clock gap move to the first valid minute, at an overlap use the earlier instant once. Show the resolved next time at activation.
2. **Edit without duplication.** Under a transaction, increment `schedule_revision`, preserve the open slot identity and replace its due time or skill version. Never use revision in the slot key. Retain the original slot when an explicit move crosses a week or zone boundary. Require a choice before merging or moving into another occupied slot. A claimed slot pins its inputs. Further edits apply to the next slot unless the user explicitly stops the current work. A completed or skipped slot stays closed.
3. **Accept a wake.** The adapter resolves the host registration to the current `occurrence_id` and `schedule_revision`. Check that the routine is enabled, due, current, permitted and unclaimed. In one SQLite transaction claim the slot and insert a unique run for it with the task and durable queue record. Ignore stale callbacks. Persist registration changes as pending until reconciled with the host. Reconcile an overdue open slot even if a callback was lost.
4. **Respect intent.** “Skip this week” closes just the selected occurrence. “Do not send this week” suppresses its pending delivery, keeping work private. Pause blocks future automatic admissions and pending dispatches. Show in-flight work and offer a separate stop. A dispatched action may already be irreversible. On resume show the next valid slot. Never replay skipped or paused slots.
5. **Recover gaps.** Record last success, expected slots, uncovered interval and next check. Default to skipping missed slots. An explicit latest-only policy can admit the newest eligible slot once. Do not flood the inbox with obsolete reports. Distinguish missing evidence, no change, revoked access and host downtime.
6. **M2 events.** Set a source baseline on activation. Deduplicate by `(routine_id, source_id, object_id, source_revision)`. Advance the cursor in the same transaction as recording the event. Ignore pre-baseline history unless requested. Confirm scope or frequency changes, retire the former trigger and reconcile the new registration. A late callback from the previous trigger has no authority.

**Race test.** Edit Friday's 20:00 report at 19:59, deliver both host callbacks, then restart. Expect one slot, one run and one private result. Repeat with a skip and expect no new delivery. Next Friday still runs.

## 5. Crashes, approvals and receipts

- Claim work with a renewable lease, an expiry and a monotonically increasing ownership token. Only the current token may checkpoint, complete or initiate a new effect. After expiry a new worker resumes from the last committed step. Check unresolved side effects first. To recover an expired `running` lease, atomically increment the token and requeue only restartable steps. A former worker's late write must fail.
- Commit the artifact, progress event and pending delivery record (outbox) together. Enforce one delivery per logical action and destination using a stable `delivery_id`. For the private inbox, insert the inbox entry and mark delivery in the same transaction. Replay finds the existing entry.
- In M2, bind the approval to the actor, account, action, target, content revision, body and attachment digest, scope and expiry. Reject stale, denied, revoked or already consumed approval. Recheck policy, cancellations and device access immediately before dispatch. Atomically consume approval and persist the submission attempt before crossing the network boundary.
- Pass the same effect key to providers supporting idempotency. After a lost acknowledgment, check the remote receipt before any retry. Without proof of non-execution or a provider guarantee, keep the action `unknown` for reconciliation and block resending. A crash just before the call can also leave an uncertain record. Preserve it on cancellation. Do not promise exactly-once effects from an arbitrary external provider.

## 6. Budgets and diagnostics

Persist reservations, counters and elapsed runtime across process restarts. Within `budgets`, define `dailyCost` in `currency`, `dailyTokens`, `maxConcurrentRuns`, `maxRunSeconds` and `maxRetries` after the first attempt. Reset daily counters at the owner's configured local midnight. Carry open reservations across the boundary. Reserve a bounded amount atomically per owner before each call, including parallel candidates, fallback and retries. Reconcile actual use and keep uncertain charges reserved. Unknown price under a hard spend cap blocks paid routing. Pause at daily budget exhaustion with the limit, spent amount and next eligible time. Keep excess concurrent work queued until a slot opens. Stop timed-out work and fail exhausted retries. No automatic change of provider or permissions may bypass a limit.

Use an allowlist for diagnostic export. Include opaque trace and run IDs, attempt, state change, time, duration, provider class, cost units and reason codes such as `source_unavailable`, `budget_exceeded`, `permission_revoked` and `receipt_unknown`. Exclude prompts, transcripts, audio, attachments, personal paths, secrets and raw provider replies. Test redaction with synthetic markers in nested errors. Export only on request.

## 7. Restore without reviving old access

1. Quiesce writes and dispatch. Snapshot SQLite consistently with versioned persona, memory, attachments and sanitized configuration at one checkpoint. Store schema and package versions, file hashes and the deletion journal position. Protect backups separately from credentials. Rebuild derived indexes instead of restoring them as authoritative data.
2. Restore into isolation with all triggers and dispatch disabled. Verify hashes and schema, run migrations on a copy and retain the last working snapshot for rollback. Invalidate all sessions, pairing codes, refresh credentials and approvals. Require fresh device pairing. Quarantine old pending actions and reconcile uncertain receipts.
3. Apply the latest independent journal of revocations, memory corrections, deletions, cancelled actions, completed effects and budget usage before allowing access or recall. Apply expiry at current time. Recheck external permissions and rebuild indexes from surviving revisions. If a newer journal cannot be verified, keep affected data and routines quarantined for owner review. A backup alone cannot prove that later deletions were respected.
4. Reopen only after checking counts, references, recall, permissions, slot history and installation health. Require explicit reactivation of restored automations. Record any residual copies that could not be erased. Never resend a restored outbox automatically.

## 8. Verification map

| Tests | Required evidence |
| --- | --- |
| T01, T02, T04, T17, T18 | Duplicate request and conflicting edit traces, revocation on open connections, independent task histories and a late speech candidate ignored after an edit |
| T03, T14, T15, T16, T19 | One real host wake, a full weekly replay and crash injection after wake, claim, checkpoint and inbox insert. Compare slot, run and result counts. Record actual sleep separately from clock simulation. |
| T05, T06, T20, T21, T22, T23 | Restore a snapshot older than a revocation and a deletion, exercise concurrent quota exhaustion, inspect offline data flow and repeat on a clean package installation |
| T07, T08, T09, T10, T11, T12 | Exercise trigger changes, delayed handoff, lost receipts, ASR cancellation, reconnect, rollback and revoked memory sources |
| T13 | Report actual device and external service coverage separately. Unavailable environments remain unverified. |
