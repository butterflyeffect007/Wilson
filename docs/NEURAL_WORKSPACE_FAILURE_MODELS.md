# Neural Workspace — failure models and recovery contract

Status: design and test requirements; not yet implemented. This document extends the repository audit and plan. It is not evidence that any failure test has passed.

## Operating rule

A failure must be visible, attributable, non-destructive, and recoverable. Wilson must never report a task as complete because a request was accepted, a build was queued, or a preview iframe loaded. Completion requires confirmation from the relevant subsystem.

Every workspace operation should carry an account ID, workspace/session ID, operation ID, source revision, and timestamp. Logs must omit passwords, cookies, bearer tokens, provider keys, and private file contents unless explicitly needed for a secure user-visible diagnostic.

## Failure-model matrix

| Area | Failure model | Detection and user-visible behavior | Required recovery / safety |
|---|---|---|---|
| Authentication | Username/password rejected | Preserve the form; show the server's safe, specific reason; do not disguise network errors as bad credentials | Retry without clearing account state; never create a second account automatically |
| Authentication | Preview origin does not send/receive the expected session cookie or bearer session | Distinguish CORS, SameSite, Secure, credentials, and origin mismatch from invalid credentials | Use the canonical account API and a short-lived, scoped session exchange; allowlist exact preview origins; never copy long-lived secrets into URLs or localStorage |
| Authentication | Session expired or revoked while workspace is open | Mark session expired; pause writes and commands; preserve editor buffer locally in the current session | Reauthenticate, then re-check account/workspace ownership before resuming |
| Authentication | Redirect target is missing, malformed, or untrusted | Stop before redirect; show a recoverable return-to-Architect action | Allowlist internal destinations; validate state/nonce; prevent open redirects |
| Authorization | Non-Architect user reaches workspace route or API | Deny before returning workspace metadata or files | Enforce authorization server-side on every read, write, preview, and command; UI hiding is not access control |
| Isolation | Two users or two workspaces request each other's IDs | Ownership check fails; no data or preview metadata leaks | Scope storage, runtime, logs, websocket channels, and artifacts by immutable account + workspace IDs; test cross-tenant denial |
| Runtime startup | Vite runtime cannot be allocated, image pulled, or dependencies installed | State moves from starting to failed with a bounded timeout and diagnostic ID | Retry with backoff; preserve files; provide logs; do not leave orphaned runtimes |
| Runtime health | Runtime crashes, is OOM-killed, or becomes unreachable | Heartbeat/health check marks it unavailable; preview shows stopped/restarting, not stale-ready | Restart from last checkpoint; cap restart loops; retain source independently of runtime |
| HMR transport | WebSocket blocked, proxy drops upgrade, or mobile network changes | Detect heartbeat loss and show reconnecting; distinguish preview HTTP availability from HMR availability | Reconnect with bounded exponential backoff; reconcile current revision after reconnect; provide manual full reload fallback |
| Preview freshness | Browser displays an old build after a new edit | Compare preview-reported revision/build ID with editor workspace revision | Label stale preview explicitly; do not call it live/current; rebuild or reconnect |
| Build | TypeScript, dependency, Vite, or asset build fails | Capture exit code and bounded stdout/stderr; identify failed revision | Keep last known-good preview available but visibly marked as older; don't overwrite it with a broken build |
| Edit integrity | Partial write, conflicting edit, or concurrent update | Detect revision mismatch/hash conflict before applying | Use atomic patch application and optimistic concurrency; show conflict diff; never silently last-write-wins |
| Data persistence | Browser refresh, app suspension, network loss, or tab closure | Track unsaved buffer and last durable checkpoint separately | Autosave drafts locally and checkpoints remotely; show unsynced state; recover after reload; do not promise persistence until acknowledged |
| Rollback | Checkpoint missing, corrupt, or rollback operation interrupted | Verify checkpoint hash and operation status before switching revisions | Roll back atomically; retain current state as a new checkpoint; if verification fails, stop and preserve both versions |
| Commands | Dangerous, runaway, or unsupported command submitted | Reject outside allowlist; enforce CPU, memory, disk, time, and network limits | Run only inside isolated workspace; support cancellation; kill process tree on timeout; no host filesystem or production credentials |
| Tool/provider | GitHub, Cloudflare, model, or package registry returns 401/403/429/5xx | Preserve provider status and request ID; don't collapse all failures into “busy” | Retry only transient/idempotent operations; respect Retry-After; require reauthorization for permission failures |
| API/network | Request times out after server may have committed the operation | Mark outcome unknown, not failed or successful | Query operation ID/idempotency key before retrying; prevent duplicate writes and duplicate deployments |
| Mobile UI | Keyboard covers editor/input, viewport resizes, orientation changes | Detect visual viewport changes; preserve focused editor and scroll position | Use single-pane switcher/expand-collapse on narrow screens; keep conversation accessible; test iPhone Safari and installed PWA |
| Accessibility | Focus trapped, controls unreachable, or status only conveyed by color | Keyboard/screen-reader checks and textual state labels | Semantic controls, visible focus, announced errors/status, adequate touch targets |
| Release/deploy | Build or deploy fails after merge/upload begins | Report exact stage and deployment ID; do not say live until health check passes | Keep prior deployment available; use immutable build artifacts and explicit rollback; never deploy from a preview action |

## Required invariants

1. **No false success:** every action has accepted, running, succeeded, failed, cancelled, or outcome-unknown states. “Succeeded” requires server confirmation.
2. **No cross-user access:** account/workspace ownership is checked server-side for every operation and websocket subscription.
3. **No secret leakage:** credentials are never embedded in preview URLs, client bundles, console logs, or ordinary telemetry.
4. **No destructive uncertainty:** timeouts and disconnects do not trigger blind retries for non-idempotent writes.
5. **No silent stale preview:** the UI displays the revision actually served.
6. **No data loss on failure:** unsaved edits and last durable checkpoints are distinguishable and recoverable.
7. **No production side effects:** preview runtime, credentials, storage, and deploy permissions are isolated from production.
8. **No false terminal claim:** Pyodide Python execution is labelled as such until a real isolated shell/runtime is provided.

## Minimum acceptance tests before release

### Authentication and access
- Correct credentials succeed from the production origin and the authorized preview origin.
- Wrong password, unknown username, offline API, CORS rejection, expired session, and revoked session produce distinct safe states.
- Redirects preserve the intended internal destination and reject arbitrary external destinations.
- Non-Architect account cannot load workspace files, preview, terminal APIs, or websocket events.
- A second account cannot read or mutate the first account's workspace by guessing IDs.

### Runtime and preview
- Runtime starts within a defined timeout and reports its exact source revision.
- Editing a component triggers HMR in that same workspace preview without manual refresh.
- Disconnect/reconnect restores HMR and reconciles revision; stale preview is clearly identified.
- Syntax/build failure leaves the last known-good preview available and reports captured diagnostics.
- Runtime crash/restart preserves source and checkpoints; restart loop is bounded.
- Stop and idle cleanup terminate processes and release allocated resources.

### Editing, commands, and recovery
- Concurrent edit conflict is detected and presented as a diff.
- Cancel and timeout stop the process tree.
- Unsupported or dangerous command is rejected before execution.
- Refresh and mobile app suspension recover the latest durable draft.
- Rollback restores a verified checkpoint atomically and itself creates a recovery point.
- Unknown write outcome is reconciled by operation ID before any retry.

### Mobile and usability
- iPhone viewport with keyboard open keeps the active editor/input visible.
- Conversation, editor/terminal, and preview can be switched without losing session state.
- Network transition between Wi-Fi and cellular does not silently discard edits.
- Statuses and errors remain understandable without relying on color alone.

## Current implementation status

The repository audit verified the existing terminal is a full-screen dialog using Pyodide for Python, and the current self-fix preview is a prepared URL in an iframe. It did not find a general per-session Vite runtime, HMR transport, or workspace API. Therefore, the runtime, isolation, HMR, and recovery tests above are release blockers—not completed capabilities.

The immediate sign-in investigation must specifically verify the actual preview hostname, account API CORS policy, cookie attributes or token exchange, redirect state, and server-side Architect authorization. Do not “fix” this by weakening authentication, sharing a long-lived credential, or creating a parallel username.
