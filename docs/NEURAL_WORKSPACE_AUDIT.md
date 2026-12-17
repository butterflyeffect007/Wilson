# Neural Workspace — verified repository audit

Audit branch: `architect/neural-workspace-foundation-2026-12-16`

## Verified current implementation

- `src/terminal/WilsonTerminal.tsx` is mounted from `src/App.tsx` when the terminal route is open.
- The terminal is a full-screen fixed dialog (`.wterm`), not an embeddable pane.
- Its editor is a controlled textarea with Python syntax highlighting.
- Execution is provided by `PyodideClient`; the UI explicitly labels this as running Python on this phone.
- The terminal contains its own persisted chat dock and agent loop.
- Self-fix uses proposal/review/live states, visible diffs, approval/decline, and undo.
- `PreviewOverlay` in `src/terminal/SimpleFix.tsx` opens a supplied preview URL in an iframe and labels it “Preview — not live yet”.
- `WilsonTerminal` polls the self-fix status and only announces a preview when the server reports `preview.state === "ready"` and supplies a URL.
- `src/accounts/ArchitectDashboard.tsx` already includes a Creative Lab tab. It is currently a separate dashboard destination.

## Verified gaps

1. There is no general-purpose shell in the browser. The current execution environment is Pyodide, not a Linux shell or a Vite process.
2. There is no discovered per-session workspace service, Vite dev-server allocator, HMR transport, or working-tree preview endpoint in the inspected client code.
3. The terminal cannot currently be embedded as a pane: its root is fixed to the viewport and owns the whole dialog.
4. The terminal chat is a separate persisted conversation; it is not the same thread state as the primary chat in `src/App.tsx`.
5. The self-fix iframe is a prepared change preview, not a live view of arbitrary edits in the current editor.
6. The current Creative Lab preview is a local visual workbench, not a running instance of the complete Wilson app.

## Implementation decision

Do not claim the Neural Workspace is live yet. The next safe implementation step is a shared workspace session contract and a responsive shell that can host the existing terminal without changing its behavior. The real Vite/HMR preview must follow as a separately isolated runtime service. It must not be simulated with a static iframe, a screenshot, or the production site.

## Release blockers

- No isolated Vite runtime or authenticated session API exists in the inspected code.
- No end-to-end test currently proves that an edit in a session changes that session's running preview.
- No test currently proves that two Architect sessions cannot read or mutate one another's workspace.
- No mobile workspace layout or keyboard test exists.

No production files, production branch, deployment configuration, or live site were changed by this audit.
