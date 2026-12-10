# Wilson's self-build loop

Wilson works through his roadmap himself, one small step at a time, on his free model. Jenny approves every step.

- **Backlog:** `selfbuild/backlog.json` (this folder). Reorder, add or remove steps here on GitHub. Small (`S`) steps go first, then `M`. `L` or `"auto": false` steps wait for help.
- **Each run:** he picks the smallest ready step, writes only the files that step lists, and opens a pull request on a `selfbuild/<step>-<stamp>` branch. The hosted preview builds automatically. It shows up in Wilson's Terminal under **Wilson's roadmap** with **Preview it**, **✦ Approve & go live** and **Decline**.
- **When:** whenever Jenny taps **Build next** (up to 4 a day), plus at most once a day on his own from the worker's existing cron.
- **Two failed tries → needs help.** A failed try is an answer the server rejects or a preview build that doesn't compile. He stops on that step until Jenny taps **Try again** or someone helps.
- **Memory:** `selfbuild/state.json` on the `selfbuild-state` branch (attempts, last run). No Cloudflare KV writes.

## What he can never do (enforced by the worker, not by asking nicely)
- Merge or deploy anything. Only Jenny's **Approve & go live** tap merges.
- Write any file the step doesn't list, or anything outside `src/` and `public/`.
- Touch the Terminal/approval flow, sign-in, keys, preview isolation, accounts, `App.tsx`, `main.tsx`, `src/core/wilson/` (his identity, honesty and safety rules), the outreach queue, or this folder.
- Add or remove a line that mentions keys, tokens, auth, admin, approval, safety, honesty or refusals.
- Use the network, browser storage, cookies or eval in self-built code.
