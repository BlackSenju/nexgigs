# NexGigs, notes for Claude Code

Read `docs/plans/README.md` before building anything. It holds the product, brand and launch decisions made outside this repo (in the owner's Claude chats), marked as decided or only proposed.

## Branches

- `main` is what is live at nexgigs.com (an Oct 28, 2026 build). Nothing from 2.0 is on main yet.
- NexGigs 2.0 is one stack of branches ending at `fix/nexgigs-signup-state-error`. Treat that branch as the base for 2.0 work, not main.
- The off-white theme is on `feat/nexgigs-2-offwhite-theme` (draft PR #31, based on the 2.0 branch).
- Founding 100 is on `feat/nexgigs-founders`, which is based on main and needs a rebase onto 2.0 (the home page moved to `src/app/(app)/page.tsx`).

## Ground rules

- Merging, deploying, database migrations on the live project, and anything that sends email or posts publicly wait on the owner's yes.
- Don't advertise a feature in the UI or in marketing copy until it exists in code.
- Checks: see the Checks section in `README.md`.
