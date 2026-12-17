# Wilson Neural Workspace

Status: architecture foundation only. This document does not change the live application.

## Product intent

A single, continuous development environment where Jenny and Wilson can work in the normal conversation while seeing the code, execution output, and the actual running Wilson application together. The preview must be a real build of the selected working tree, never a hand-drawn mockup or stale screenshot.

## Existing capabilities to reuse

- `src/terminal/WilsonTerminal.tsx`: existing terminal experience, code editor, Pyodide execution, agent conversation, and self-fix handoff.
- `src/terminal/SimpleFix.tsx`: existing proposed-change card, diff disclosure, approval flow, and iframe preview overlay for a prepared self-fix preview.
- `src/terminal/selfFix.ts` and `src/terminal/selfFixPipeline.ts`: existing review / publish / undo lifecycle.
- `src/components/WilsonOrb`: real Wilson visual identity and Orb.
- `src/accounts/ArchitectDashboard.tsx` and `src/accounts/CreativeLab.tsx`: existing Architect-only entry point and isolated visual workbench foundation.

Important distinction: the current Python terminal is not a general Linux shell, and the current self-fix iframe is a prepared PR preview—not a continuously running Vite preview of arbitrary working-tree edits. The workspace must label these honestly until the missing runtime exists.

## Target experience

One workspace, three persistent work surfaces:

1. **Conversation** — the ordinary Wilson conversation, with shared task context and streaming responses.
2. **Code and terminal** — file tree, editor, command history, stdout/stderr, task progress, and cancellable runs.
3. **Live application preview** — a real isolated dev/build server for the selected workspace revision, embedded beside the code and refreshed on successful hot updates.

The surfaces should be resizable on desktop and become switchable, expandable layers on iPhone without losing session state. The conversation remains available throughout; no bouncing between separate pages.

## Build sequence

### Phase 0 — safety and inventory
- Keep all work on this feature branch.
- Map current Terminal, self-fix, preview, Architect routing, authentication, and build/test paths before editing.
- Record existing behavior and add regression tests before changing shared routing.
- Never deploy, merge, publish, or approve a self-fix as part of workspace development.

### Phase 1 — unified workspace shell
- Introduce an Architect-only Neural Workspace entry point.
- Reuse the existing terminal and self-fix conversation rather than creating a second chat or a fake terminal.
- Add a responsive three-pane shell: conversation, code/terminal, preview.
- Retain current terminal access checks and Architect identity checks.
- Keep Creative Lab as a visual-design surface inside the workspace, not as a disconnected dashboard destination.
- Until a real app preview is connected, show the existing PR preview only when its URL and ready state are verified; otherwise show an honest unavailable/idle state.

### Phase 2 — real working-tree preview
- Add an isolated per-session workspace runtime with a real Vite dev server and hot module replacement.
- Preview the exact working tree being edited, not the production site and not a mocked component.
- Use short-lived, scoped session credentials; never expose GitHub, Cloudflare, or model-provider secrets to the browser.
- Enforce origin isolation, resource limits, inactivity cleanup, and strict session ownership.
- Provide clear runtime states: starting, ready, rebuilding, failed, stopped.

### Phase 3 — safe code operations
- File reads and diffs are visible and attributable.
- Edits are staged as reviewable patches; no silent writes to the protected branch.
- Run formatting, type-checks, targeted tests, and production build with captured output.
- Every operation is cancellable; preserve checkpoints and provide reliable rollback.
- Commands run in an isolated allowlisted environment, never as an unrestricted shell on the public web client.

### Phase 4 — integrated Wilson intelligence
- One task context spans conversation, file inspection, terminal output, tests, and preview.
- Wilson explains the intended change before applying it, then reports exact files and checks.
- The activity stream is sourced from real events; never fabricate progress.
- Context includes the current branch, dirty files, active preview revision, latest test results, and pending approvals.

### Phase 5 — verification and release gate
- Test desktop and iPhone layouts, keyboard behavior, session isolation, auth expiry, cancellation, reconnects, preview errors, and rollback.
- Run existing terminal, self-fix, keyboard, account, and production build checks.
- Review the complete diff with Jenny.
- Only a separate, explicit user instruction containing **Live** can authorize deployment.

## Non-negotiable safeguards

- Architect-only access for repository write operations.
- User data, memory, and sessions remain separated by account; no cross-user workspace visibility.
- No production write, merge, publish, or deployment from a preview action.
- No secrets in client bundles, local storage, logs, or preview URLs.
- No claiming a live preview exists until a real isolated runtime is connected and verified.
- Minimal, scoped changes; preserve unrelated app behavior.
