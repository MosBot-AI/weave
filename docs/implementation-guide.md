# Weave implementation guide

[简体中文](implementation-guide-zh.md) · [Full plan](implementation-plan.md) · [Runtime contracts](runtime-contracts.md) · [Task manifest](implementation-tasks.json) · [Offline demo](design-review.html)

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

## Start here as the lead

1. Read [AGENTS.md](../AGENTS.md) and the runtime contracts. Inspect the working tree and preserve existing work. Use only this project and deliberately selected public dependencies. Respect separate grants for real accounts, spending, personal data, third-party sends and publishing. Without permission use synthetic inputs in isolation. Label simulations.
2. Run the commands below from the repository root. W01 and W02 are the initial tasks. Check live project status, commits and evidence before every assignment. Assign one owner per task in an isolated checkout. The lead records ownership before dispatch and checks again before work starts to prevent duplicate claims.
3. A owns shared contracts, lockfile, configuration and integration. B owns migrations exclusively. C owns proactive work, D mobile interfaces, E speech, F user interfaces and Q independent verification. Authors run module tests. Q prepares counterexamples and reviews each stage. Follow JSON `scope` paths and route cross-boundary changes to their owners.
4. Record task ID, owner, commit, commands, exit codes, artifacts, evidence type and limitations. Preserve failing input, fix, reproduce and regress. Continue unaffected work. W14 builds M1 from verified W08–W12 and W22 commits and their prerequisites, isolated from concurrent M2 changes. W20 retests the candidate archive. W21 delivers the same digest.

```sh
python3 scripts/check_plan.py
python3 scripts/project_ready.py
```

## Track progress in GitHub Projects

[Delivery board](https://github.com/orgs/MosBot-AI/projects/6/views/1) · [Ready to claim](https://github.com/orgs/MosBot-AI/projects/6/views/2) · [By agent](https://github.com/orgs/MosBot-AI/projects/6/views/3) · [Milestones](https://github.com/orgs/MosBot-AI/projects/6/views/4) · [Review and blockers](https://github.com/orgs/MosBot-AI/projects/6/views/5)

Use Python 3.9+ and GitHub CLI authenticated for this private project. Updates need project write permission. The second command only reads. It never claims or changes a card. The manifest defines scope and prerequisites. The live board owns execution state. When offline, `python3 scripts/check_plan.py --ready --state .weave/state.json` is a simulation only and cannot establish a claim.

1. **Claim.** Select a `Ready` card with a blank `Agent`. For each item in `Depends on`, verify its `Done` status and `Evidence` link. `Role` denotes the workstream. Enter the unique worker handle and branch in `Agent`. Move to `In Progress` and reread. Claims are not atomic. Escalate conflicts to the lead.
2. **Update.** Append progress in English while preserving the title, task ID, dependencies and original checklist. Use `Backlog` for upstream waits and `Blocked` for actual obstacles. Record reason, impact and unblock conditions. Clear `Agent` when releasing a claim.
3. **Verify.** Put a sanitized verification link in `Evidence` and move to `Review`. Follow the ordinary and milestone gates above before moving to `Done`. If authorized conversion to a repository Issue occurred, close it as completed too. The script resolves full commit URLs against GitHub before unlocking dependent work. Reviewers still inspect the results.
4. **Continue.** On completion the lead follows downstream links and manually promotes eligible unclaimed cards to `Ready`. On reopen recheck affected successors, preserve history and flag invalid evidence. Keep project drafts private unless authorized to convert them into public Issues.

After verification, push the reviewed commit and its bilingual evidence to the corresponding GitHub development branch before closing the card. Compare the remote ref from `git ls-remote --heads origin` with `git rev-parse HEAD`. Use the full GitHub commit URL for `Evidence` and permanent links to both reports in the card body. A failed push or mismatched SHA keeps the item in `Review`. Keep milestone approval, merging to main and release authorization separate.

## Assignment and integration

Windows are targets relative to T0. Fixtures and isolated tests can start early. Wait for prerequisites to pass before real integration. Q uses the demo environment in W08. W14 reruns on the real host. For cross-module cases such as T15, the named task designs the test and integration determines acceptance. This avoids making an upstream task wait for downstream code.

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

## Acceptance and release

- **M1 beta** requires all of T01–T06 and T14–T24. Use one archive for a clean host, real model, real read-only source, local transcription, actual wake-up with the UI closed and private delivery. T14 can replay multiple Fridays with a controlled clock. T03 requires an actual wake-up. Test microphone capture in a trusted browser context. A narrow desktop viewport proves only the web flow.
- **M2 candidate** reruns M1 and passes T07–T12 on the same build. Protocol simulations, controlled receivers and substitute providers prove only the corresponding logic. Execute all four strategies and at least one real streaming path for live captions. Never promise an unverified provider integration.
- **T13** starts with Q in W02. W14 checks each environment claimed in M1. W20 repeats the checks and adds M2 coverage. Mark paths without devices or credentials unverified and disable them. This cannot waive mandatory real checks for M1 or M2. Unauthorized sends, excessive access, duplicate actions, silent task loss or unrecoverable migrations block release.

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

## Delivery report

Report four things each time. List available entry points, package version and reproduction command, then tested environments and evidence, remaining gaps and their impact, and the next task or rollback steps. Label each check unrun, simulated pass, real pass or failed. Follow repository requirements for versioning, bilingual changelogs and publishing permission.
