# NexGigs, notes for Claude Code

Read `docs/plans/README.md` before building anything. It holds the product, brand and launch decisions made outside this repo (in the owner's Claude chats), marked as decided or only proposed.

## Branches

- `main` is what is live at nexgigs.com. It's the Oct 28, 2026 build plus PRs merged Dec 2, 2026: #29 (Founding 100 page and admin Founders tab), #30 (Android targetSdk 36, 1.0.7), #32 (pre-launch copy: no "escrow", the Founding 100 as the one call to action, signed-out menu trimmed), #36 (live chat updates) and #38 (install card kept off chats and gig pages). Nothing else from 2.0 is on main yet.
- NexGigs 2.0 is one stack of branches. Since late Dec 2, 2026 the whole release is on the top branch `fix/nexgigs-2-messages` (#37): the stack, #11 (prod RLS hardening), #31 (off-white theme) and #33 (these docs). Treat that branch as the base for 2.0 work, not main.
- The release plan (order of the live database changes, owner-only setup, checks) is summarised in the owner's Drive doc "NexGigs — Current Status". Don't run `supabase db push` on the live project: its migration history uses different version numbers.
- When 2.0 merges into main, carry the Founding 100 work across. Still open on 2.0 (found late Dec 2): the signed-out top bar says "Join NexGigs" and links to `/signup`, where main's "Get Started" links to `/founders`, and the desktop sidebar has lost main's "Join the Founding 100" card. The home page card is there. #29 and #32 edit the old home page `src/app/page.tsx`, and 2.0 moved the home page to `src/app/(app)/page.tsx`. They also touch `navbar.tsx`, `desktop-sidebar.tsx`, `install-and-beta.tsx` and `pwa-install.tsx`, which 2.0 and #31 edit too.

## Ground rules

- Merging, deploying, database migrations on the live project, and anything that sends email or posts publicly wait on the owner's yes.
- Don't advertise a feature in the UI or in marketing copy until it exists in code.
- Checks: see the Checks section in `README.md`.
