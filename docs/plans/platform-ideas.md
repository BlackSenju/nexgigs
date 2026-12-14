# Platform ideas build plan (16 items, 3 phases)

Decided (owner, Dec 2, 2026): "all those suggestions that you made, let's write it up and let's put that in the plan so that we don't forget to implement those." So all 16 are on the plan. The phase order, the steps and the "twist" on each are Claude's proposals. Nothing here is built yet.

The owner's direction for 2.0 (their words, Nov 18): "innovative but also addictive that keep people coming back", looking at Uber and Airbnb, "but I want it also be professional". And (Dec 2): take what major platforms do, Facebook, Instagram and TikTok included, "but try to somehow improve it or make it better for our application".

Code references point to `fix/nexgigs-signup-state-error`. The full research with sources is in the owner's project files (`NexGigs_Platform_Comparison.md`), and the same plan is in the owner's Claude Doc "NexGigs 2.0 Platform Ideas Build Plan".

Phase 1 goes in before launch, next to the blockers in launch-status.md. Phase 2 is the first months after launch. Phase 3 waits until there are enough finished jobs to power it.

## Phase 1: before launch

1. Finish the hire, pay, done, rate loop (Uber, Airbnb). Found: `hireGigger`, `completeJob`, `cancelJob` in `src/lib/actions/payments.ts` and `submitRating` in `src/lib/actions/ratings.ts` have no UI callers. `acceptApplication` (`src/lib/actions/applications.ts`) only flips statuses, so no money moves and no XP is earned. Fees are always computed at the free tier (`payments.ts`, around line 118). Steps: Accept opens checkout with one total, the gig page gets Mark done with a finish photo, both sides rate with reviews held until both submit, switch fees to the decided 10% customer fee with 0% from giggers (see fees.md). Twist: the finish photo becomes the gigger's work clip (item 9). Done when: a staging gig goes post, paid, rated, the gigger sees the payout, and both reviews show after both submit.
2. Take down the Ghost Wall. Found: `/ghost-wall` (`src/app/(app)/ghost-wall/page.tsx`) publicly lists members with 3+ ghosting reports in 90 days by first name, last initial and city. There is no in-app report form. Steps: remove the page, keep reports private for admin review and the quality badge, add an in-app no-show report. Twist: show the good side publicly ("on time 98%"). Done when: the page is gone and reports only reach admin and badge math.
3. Make the safety page honest (Thumbtack). Found: `src/app/(app)/safety/page.tsx` promises live GPS, a panic button and phone masking, none of which exist. The background check button says Coming Soon (`settings/page.tsx`). Persona ID check works. Steps: rewrite around ID check, block and report, payment hold and 911. Later twist: "I've arrived" and "I'm done" check-ins for in-home jobs that a chosen contact can see. Done when: every feature the page names works. Done Dec 3, 2026 (dd618aa on the 2.0 branch): the page now lists only ID check, Report, Block, paying through NexGigs, in-app messages and blind reviews, and tests/safety-page.test.cjs keeps the old promises (live GPS, panic button, background checks, emergency contact) off it.
4. A plain promise on every booking (Thumbtack Guarantee, TaskRabbit pledge). Found: nothing exists, `/insurance` is Coming Soon. Steps: pick the promise (for example money back if a gigger no-shows on a job paid through NexGigs), lawyer review, one line on every booking and checkout screen, a terms page on how to claim. Open: the amount and terms are the owner's decision. Don't build the copy until they decide.
5. Ask "Hire or work?" at sign-up (Uber, Airbnb). Found: every account is both gigger and poster (`src/lib/actions/auth.ts`, around lines 53 to 55) and everyone lands on `/dashboard` (around line 142) with a 9-step tour. Steps: one question after sign-up, hirers land on "What do you need?", giggers land on nearby gigs with a 3-item setup (skills, payout, ID), a one-tap switch in Account. Also fixes launch blocker 4. Done when: each kind of new account lands on the right home on web and Android.
6. Hide unfinished screens (Airbnb). Found: `/guilds` (detail page shows sample data), `/learn`, `/insurance`, 5 rewards items, 5 business features, placeholder testimonials on `business/page.tsx`, logo upload. Steps: hide each from navigation and links until it works. Done when: a new user can't reach a Coming Soon screen.
7. Shareable gigger card (Instagram reposts, TikTok). Steps: one tap makes a branded card (photo, rating, hire-again %, "Book me on NexGigs", Connected N logo) sized for Stories, TikTok and Facebook, linking to the profile. Helps fill the Founding 100. Done when: a gigger can make and share it from their profile.

## Phase 2: first months after launch

8. Describe it once (Thumbtack AI, Facebook Marketplace AI). Found: posting takes 5 steps; `matchJobsForUser` and `suggestPricing` in `src/lib/ai.ts` look unused; matching is a rule score in `job-matching.ts`. Steps: one "What do you need?" box where a photo, voice note or text fills the form, suggests a price and shows 3 matches with a reason each. Twist: prices come from real paid NexGigs jobs in that ZIP. Done when: a hirer can post from one photo and a sentence.
9. Work reels and a local feed (TikTok Local feed, Instagram Reels). Steps: before-and-after clips on profiles and a local feed, each tied to a real paid job marked Done, with a button to book that gigger. Depends on item 1.
10. Open Today posts (Instagram Stories, Close Friends). Steps: a gigger posts "Open today 2 to 6 PM, Bay View" in one tap, it reaches their regulars first then nearby hirers, each slot is bookable from the post, it expires after the day. Depends on item 11.
11. Instant Book for simple gigs (Thumbtack). Found: `src/lib/actions/scheduling.ts` has availability actions with no screen; Recurring is only a label. Steps: giggers set availability and a flat price for common jobs (errands, lawn, moving help), hirers pick a slot and pay, bigger jobs keep the quote flow. Twist: the same engine runs Regulars, recurring plans and Open Today. Done when: a hirer books a Saturday 10 AM lawn mow in a few taps.
12. Photos in messages, then quotes in chat (Airbnb). Found: realtime 1:1 chat with AI reply suggestions, no photos, read receipts or typing indicator; it warns on phone numbers but still sends them (`src/lib/moderation.ts`). Steps: photos first, then read receipts, then "Send a quote" that becomes a booking with the item 4 promise attached.

## Phase 3: once there are enough finished jobs

13. Trust summary and photos on profiles (Thumbtack, Airbnb, Marketplace). Steps: a 3-line summary built only from paid jobs (jobs done, on-time rate, regulars who came back), hire-again % ahead of XP for strangers, "Hired on NexGigs" on each review, a short price list, best work photo in match results, optional job photo on gig cards.
14. Ask your neighbors (Nextdoor Faves). Steps: "Who's good for gutters in Bay View?" answered only from verified NexGigs hires and ratings.
15. Map of finished jobs (Instagram Map). Steps: neighborhood counts like "14 lawns done near you this month", never a home address. The gig map already uses a coarse location grid.
16. Do it together (Facebook Marketplace Collections). Steps: a shared household so a partner can see, approve and pay for jobs; neighbors can split one job, like two driveways plowed the same morning.

## Still waiting on a decision (proposed Nov 18, never answered)

- Regulars: one-tap rebook, recurring jobs, payment held.
- A quarterly quality badge, like Airbnb Superhost. Skip streaks and discounts.
- Flat-price car-sized errands (Marketplace pickups, returns, donations), about $15 to $25, around a 12% customer fee (now superseded by the 10% fee with a $3 minimum in fees.md), giggers keep 100%. Skip prescriptions and alcohol.

Items 1, 11 and 13 lay the groundwork for all three. Ask the owner before building any of them.

## Added Dec 3, 2026: ideas taken from Detour Social

Decided to plan (owner, Dec 3, 2026): "Add these to the plan". Like the 16 above, the order, steps and details are Claude's proposals. Nothing here is built yet.

First feature after the 2.0 release (it doesn't block 2.0; the honest safety page in item 3 was the before-launch part):

- Verified check-in. When the gigger arrives, they tap "I'm here", a quick location check confirms they're at the job, and the customer gets a ping. An "I'm done" tap closes the visit. It's item 3's later check-in twist, brought forward, and once it works the Safety Center can get a card for it. Use a coarse distance check at the moment of the tap, never live tracking. Privacy guard: a "you're near the job" answer could be used to find someone's address (the same kind of leak closed in 6a58e65), so the check runs on the server, only for the hired gigger on an active job, at most once per visit (rate-limited), compares against the private job address without ever sending it to the phone, and only answers arrived or not. Done when: a customer gets an "arrived" ping that only fires when the gigger is near the job address, and nobody else can call the check.

After launch:

- Regulars tiers. A customer's status with a gigger grows each time they rebook that same gigger, shown on both sides. It sits next to one-tap rebook and the quarterly Superhost-style badge (see "Still waiting on a decision" above, which those still need a yes on), and shares Instant Book's engine (item 11). Tier names and any perks are still to be picked. Keep perks off the fee itself, since the fee is set in fees.md.
- Bring a Friend. Someone who invites a new customer or gigger gets a reward once that person finishes their first paid job. Giggers pay no fee (fees.md), so a fee credit only works for customers: a customer who brings a friend gets a credit on their next service fee, and a gigger gets something they can use instead, such as a free boost (below) or a free instant payout. The Founding 100 invite links (`inviteUrl` and `?ref=` codes in `src/lib/emails/founders.ts`) are the pattern to copy, but they only cover /founders sign-ups today, so every member needs their own code first. The reward amounts are still the owner's call.
- Off-peak boosts. A paid way for a gigger to show up first on slow days or hours. Fits the boosts idea in the fee research, and never charges anyone to see or bid on jobs. Every boosted result carries a visible "Boosted" label, so paid placement is never passed off as a normal ranking.

Skipped for now (proposed by Claude, the owner agreed with the list): a points wallet, because points would complicate the 10% fee, and neighborhood leaderboards, which feel more like a game than a professional tool.

## Added Dec 10, 2026: AI agent ideas (after launch)

Decided to plan (owner, Dec 10, 2026, in their main chat): "Add to NexGigs plan". All three come after the launch blockers. The steps and details are Claude's proposals. Nothing here is built yet.

- Missed-call desk (a gigger Pro tool). When a customer messages and the gigger is busy, an AI replies for them, quotes from the gigger's own price list and books an open slot. It's a Pro Gigger tool. The Dec 10 ask called it a $9.99 plan, but the owner set Pro at $7.99 on Dec 4 (fees.md), so check which price the owner means before building. Depends on the price list and service area in profiles-and-business-tools.md and on Instant Book (item 11). Guardrails: every AI reply is labeled as the gigger's assistant, it only quotes prices the gigger set, and the gigger can take over the chat at any time.
- Agent-ready NexGigs. Let people's own AI agents post a gig or book a gigger for them ("find someone to shovel my driveway by 7 AM"), which Taskrabbit and Thumbtack don't offer. That means a documented way in for agents (for example an API or MCP server) that uses the same fee, safety rules and payment flow as the app. Guardrails: the person signs in and grants the agent access, and nothing gets paid or booked without that person's own confirmation in NexGigs.
- Paperwork helper for giggers. Tracks earnings and other business basics for taxes, like a yearly earnings summary and mileage, tied to the Behind the Business content. It overlaps the yearly tax summary already listed as Soon for Elite (fees.md), so build them as one. `src/lib/actions/earnings.ts` and its CSV export are the starting point, after its hard-coded 3% fee is fixed (fees.md). It organizes records and isn't tax advice.


## Added Dec 14, 2026: two more gigger tools (proposed, after launch)

Proposed, not decided. On Dec 14 the owner asked, in their main chat, to add research openings that fit their other businesses to those businesses. Claude picked these two as the ones that fit NexGigs, so the owner hasn't said yes to either one yet. Both sit next to the paperwork helper above and come after the launch blockers. Nothing here is built.

- Job paperwork from a text. A gigger texts or types rough job notes (what, where, price, start date) and NexGigs turns them into a written contract, then later a written change order or a lien waiver when the customer asks for one. The research says Wisconsin's home improvement rule (ATCP 110) asks for written contracts, written change orders and lien waivers on request for that kind of work. Caveat: the research only lightly checked ATCP 110, so confirm what it actually requires, and a Wisconsin attorney should approve the templates once before any gigger uses them. NexGigs fills in the gigger's own details and doesn't give legal advice. Could share the price list from profiles-and-business-tools.md and the paperwork helper's records.
- Hours record for giggers. A dated record of the hours a gigger worked through NexGigs (job, date, start and end, from check-in and check-out where they exist), which they can download or share. The research says FoodShare now, and BadgerCare from July 2027, ask some adults to show 80 hours of work a month, and gig workers have no pay stub to show. Open question: the research didn't find how Wisconsin accepts this kind of proof, so check that before promising anyone it counts. Hours would come from the verified check-in above once it exists, and the gigger only shares a record when they choose to.

## Added Dec 14, 2026: agent commerce findings (after launch)

On Dec 14 the owner told their main chat "Pass it to NexGigs" about a night of research on AI agents that buy for people. These are research findings to check, not decisions. They fill in "Agent-ready NexGigs" above and add a verified layer. Every earnings figure in the research is the researcher's estimate, and the research couldn't read this repo, so the "In the code today" notes below are Claude's own check of main on Dec 14.

The research's verdict: no new company. Build two NexGigs features after the first real paid gig. One is verified giggers with proof an agent can read. The other is an agent door for posting a gig and booking a gigger, with the owner approving the spend. Suggested order: first real paid gig, then readable public pages, then the verified mark, then the agent door.

1. Readable public pages. Each gigger and service with a fixed price or range, service area, hours and reviews, in standard schema markup, so an agent (and ordinary search) can compare them. In the code today: profile pages (`src/app/(app)/profile/[id]`) and storefronts (`src/app/store/[slug]`) exist, but there's no schema markup and no sitemap. Prices and service area wait on the price list in profiles-and-business-tools.md.
2. Agent door. A small remote MCP server with a few actions: search giggers, read a profile, post a gig, list offers, accept an offer. The owner signs in to their NexGigs account once and can disconnect. In the code today: no public API or MCP server. Same fee and safety rules as the app.
3. Owner approval before money moves. The agent prepares the booking, the owner confirms in NexGigs, then the normal card hold runs. In the code today: the card hold exists (`capture_method: "manual"` in `src/lib/stripe.ts`).
4. Card checkout for agent wallets. The research thinks one-time cards from agent wallets (like Link or PayPal) work in the normal Stripe card form with no new work. That's the researcher's read and isn't tested.
5. Guardrails. Label gigs an agent posted, cap how many gigs one account can post, block the abusive task types an early study of an agent-hiring site flagged (fake accounts, impersonation, review manipulation), and pay giggers only through the platform. In the code today: `src/lib/request-limits.ts` caps sign-ups, checkout and messages, but not gig posting (`createJob` in `src/lib/actions/jobs.ts` has no limit).
6. Verified layer on the same pages. Wording must be factual, like "license active on this date, certificate on file through this date", never a promise. Insurance certificates have to be collected from the gigger and watched for expiry. In the code today: Persona ID checks run, and `nexgigs_skills` already has license fields (see item 2 in profiles-and-business-tools.md), but nothing shows a verified mark yet. Open pricing question: the research suggests a $5 to $10 badge or folding it into Pro at $7.99 (fees.md). Not decided.
7. Giggers first. None of this matters without real supply. On Dec 14 NexGigs had 18 accounts, 1 gig and 0 orders.

Cheap tests the research suggests (proposed, none started):
- Publish plain pages for three real services with price, area and hours in schema markup, then check weekly for four weeks whether ChatGPT, Gemini, Claude and Google AI Mode show NexGigs.
- Offer a free Verified mark to a handful of known giggers and count how many upload a license or insurance certificate. If fewer than half do, the badge has no pull.
- Ask Wisconsin's licensing agency (DSPS) whether its license lookup for approved third parties covers trades licenses and what access costs. That's an email, so it's the owner's to send.
