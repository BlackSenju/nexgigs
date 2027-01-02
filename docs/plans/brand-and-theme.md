# Brand and theme

## Logo

- Decided: the new logo is the orange "Connected N", an N drawn as 4 connected dots. It replaces the old fist mark.
- Done in 2.0 (owner, Dec 3: "the upgraded logo is the N and then NexGigs"): the site header shows the Connected N, then the NexGigs wordmark in the main text colour, as in the owner's lockup `NexGigs-logo-light-surface.png` in Drive. The mark is drawn inline (`src/components/layout/connected-n.tsx`) from `public/icons/connected-n.svg` (the owner's `Connected-N.svg` from Drive).
- The tab icon (favicon), the home-screen and install icons, the iPhone icon and notification icons use the Connected N too (`public/icons/connected-n-*.png`). The old fist files stay in `public/icons` but nothing on the site uses them.
- The Android app's icon, opening picture and long-press shortcuts use the Connected N from build 1.0.8 (code 10) on. `scripts/android-icons.cjs` draws them from `public/icons/connected-n.svg`. Phones keep the fist until the owner uploads that build to Google Play (`android-app/README.md` has the steps). Builds up to 1.0.7 show the fist.
- Type: Inter.

## Site and app colors

- Decided (owner, Dec 2, 2026): "make the off-white the standard, and then people can change to the dark mode if they want to". Off-white is the default. Dark mode is an option the user picks. It does not follow the system setting.
- Decided: the owner approved the off-white home page mockup that uses the tokens below.

| Token | Light (default) | Use |
| --- | --- | --- |
| Background | #FAF8F5 | Page background |
| Card | #FFFFFF | Cards, so listings and profiles stand out |
| Fill | #F1EDE7 | Inputs, chips, subtle fills |
| Line | #E6E0D8 | Borders and dividers |
| Ink | #17140F | Main text |
| Secondary | #5F5A54 | Secondary text |
| Hint | #6F6962 | Hints and placeholders |
| Brand orange | #FF4D00 | Buttons, logo, big headings |
| Accent ink | #C23C00 | Orange for small text and links |

Contrast rules (checked Dec 2): ink, secondary, hint, #C23C00 and dark text on orange all pass. Two combinations fail and must not be used: #FF4D00 as small text on off-white (3.1:1), and white text on orange (3.3:1).

- Proposed: keep the background a soft off-white, not pure white and not a heavy cream. Heavy cream looks yellow on phones and sits too close to another brand of the owner's, so stay near #FAF8F5.
- Proposed: social videos keep the dark look (#0A0A0A background). See marketing-motion.md.

## Where the theme work lives

Found on branch `feat/nexgigs-2-offwhite-theme`, draft PR #31, based on `fix/nexgigs-signup-state-error`. Decided (owner, Dec 2, 2026): it ships with 2.0. It's merged into the 2.0 top branch `fix/nexgigs-2-messages` (#37) as `1a6fc27`, and the Founding 100 and admin screens built after it were converted to its colours.

- `src/app/globals.css`: light tokens in `:root`, dark tokens in `[data-theme=dark]`. The zinc and red, green, blue, yellow, amber, emerald and orange scales are CSS variables that flip.
- `src/lib/theme.ts`, `src/components/theme/theme-script.tsx`, `theme-toggle.tsx`, `use-theme.ts`: boot script and toggle. The choice is saved per device in localStorage under `nexgigs-theme`, default light.
- Toggle: a moon button in the navbar, the auth header and the styleguide, plus an Appearance picker in Settings.
- `text-white` became `text-foreground` in most places and `text-accent-fg` on orange fills. It stays white on photo overlays and red buttons.
- Job map uses Mapbox light-v11 and dark-v11. Android colors, `twa-manifest` colors and the PWA manifest background were updated too (Android needs a new app build to pick them up).
- `scripts/check-theme-contrast.cjs` and `tests/theme-contrast.test.cjs` check contrast in both looks.

Still to do on that branch:

1. Check the signed-in screens (dashboard, settings, messages, admin) in both looks. Only the guest home and gigs pages were checked.
2. Saving the choice to the user's account (needs a database change). Not started.
3. Merge only after the rest of the 2.0 stack, on the owner's yes. Rebase onto the latest 2.0 branch first.
4. `feat/android-target-36` (#30, now on main) also edits `twa-manifest.json` (version lines only), so expect a small conflict there.
5. #29 and #32, both on main since Dec 2, edit `navbar.tsx`, `install-and-beta.tsx`, `pwa-install.tsx` and `desktop-sidebar.tsx`. When 2.0 and this branch reach main, keep #32's copy (Founding 100 links, signed-out menu, Install prompt for members only) and this branch's colors. #32's new buttons use `text-white` on orange, so switch those to `text-accent-fg`.
6. The Android colors here also need a new Play build after 1.0.7 (versionCode 10 or later).
