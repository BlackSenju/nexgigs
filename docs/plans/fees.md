# Gig fees

## Decision

Decided (owner, Dec 2, 2026, in their research chat): "10% for the customers and nothing for the giggers, because the giggers the ones looking for jobs or gigs."

- Customers (posters) pay a 10% service fee on top of the agreed price, shown as one line before they book.
- Giggers pay nothing. They keep 100% of the agreed price.
- Decided (owner, Dec 2, 2026): "Yes, $3 minimum". The customer fee is 10% or $3, whichever is more. So any job under $30 carries a $3 fee.
- This replaces today's code, which charges giggers 5% and customers 7% on a free-to-free job.
- Done for giggers in 2.0 (owner: "Yes, 0% in 2.0", Dec 3, commit 3766457): `GIGGER_COMMISSION = 0` in `src/lib/gig-payments.ts`, plans no longer sell a commission, and the terms say giggers keep 100%. 
- Done for customers in 2.0 (owner: "Yes, add it to 2.0", Dec 3, commit 8c85225): `DEFAULT_POSTER_FEE = 0.10` and `MIN_POSTER_FEE_CENTS = 300` in `src/lib/gig-payments.ts`. Business plans keep 7%, 5% and 3%, now a saving against 10% (30%, 50%, 70%). The $3 minimum holds on every plan, so a small gig still covers Stripe's card fee (owner: "Yes, keep it on all", Dec 3). The hire dialog and hired page say "Service fee ($3.00 minimum)" when it applies. No migration: the database only checks that the amounts add up.

Example: a $60 job. The customer pays $66, the gigger gets $60, NexGigs gets $6 before Stripe's card fee (about $2.20).

## Still open

- Decided (owner: "Yes, go with it", Dec 4): gigger plans sell tools, not a lower commission. Pro ($7.99) is about getting found, Elite ($14.99) about getting booked more.
  - Built in 2.0 (commit 076f505): Pro and Elite applicants are listed first on the hirer's applicant list (Elite, then Pro), with a plan badge and each gigger's rating; a "Best rated" sort ignores plans. Instant Match adds 10 points for Elite and 5 for Pro, and the match reason names the plan. The plan page now says "Listed ahead of free giggers when you apply" / "Listed first when you apply" in place of the old search-placement lines, which only lifted gigs a member posted.
  - Listed as Soon on the plan page, to build after 2.0: Open Today posts (1 a day on Pro, unlimited on Elite), 3 slow-day boosts a month (Elite), free instant payouts where NexGigs pays Stripe's instant payout fee (Elite), and a yearly tax summary (Elite).
  - Business Starter now charges 7% against the free 10% (2.0). Ask the owner before changing any plan.
- Shop sales use their own fee (`SHOP_MARKETPLACE_FEE_BPS`, default 1000 = 10%, in `src/lib/fees.ts`). This decision is about gigs, not the shop.
- Shop money rules for local handoffs, decided by the owner on Dec 3 (seller audit Q1-Q25; none built yet, all after 2.0):
  - Meetups are built before partner pickup spots. For both, NexGigs holds the seller's money until the handoff code is entered; shipping and delivery orders keep paying at checkout.
  - Buyer no-show at a meetup, or an item not collected from a partner in time: the buyer is refunded minus a no-show fee that goes to the seller. Fee = 10% of the order, $5 minimum, $25 maximum.
  - Meetup place not agreed within 48 hours of paying: the buyer can cancel for a full refund.
  - Partner pickup pilot: NexGigs pays the partner $1 a pickup from its 10% shop fee; NexGigs refunds an item lost at a partner up to $150, which is also the partner order cap.
  - Options can add a price (2XL +$3). Custom-order deposits up to 50%, refundable until the seller marks the work started. Classes: no refund within 24 hours of class.
  - Full list: the seller-readiness audit's owner answers.

## Where the code sets gig fees today (change later, not done yet)

Found on `fix/nexgigs-signup-state-error`, Dec 2, 2026:

1. `src/lib/constants.ts`: `PRICING_TIERS` (gigger commission 5%, 3%, 1%; poster fee 7%, 5%, 3%) and `calculateFees()`.
2. `src/lib/actions/payments.ts`, around line 118: `calculateFees(input.agreedPrice, "free", "free")`, always the free tier.
3. `src/lib/subscription-config.ts`: `commission` and `posterFee` per plan, plus feature lines like "3% commission (save 40%)".
4. `src/lib/actions/earnings.ts`, around line 39: hard-coded `giggerCommission = 0.03`, so the earnings screen and CSV export show a fee giggers won't pay.
5. Copy that names the old fees: `src/app/(app)/subscription/page.tsx`, `src/app/(app)/business/page.tsx`, and `src/app/(app)/terms/page.tsx` (whose numbers already disagree with the code). The terms change needs a lawyer's look.

Do this together with platform-ideas.md item 1 (the hire, pay, done, rate loop), since no gig payment is taken yet. Merging and deploying wait on the owner's yes.
