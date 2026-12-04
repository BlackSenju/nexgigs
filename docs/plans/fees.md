# Gig fees

## Decision

Decided (owner, Dec 2, 2026, in their research chat): "10% for the customers and nothing for the giggers, because the giggers the ones looking for jobs or gigs."

- Customers (posters) pay a 10% service fee on top of the agreed price, shown as one line before they book.
- Giggers pay nothing. They keep 100% of the agreed price.
- Decided (owner, Dec 2, 2026): "Yes, $3 minimum". The customer fee is 10% or $3, whichever is more. So any job under $30 carries a $3 fee.
- This replaces today's code, which charges giggers 5% and customers 7% on a free-to-free job.
- Done for giggers in 2.0 (owner: "Yes, 0% in 2.0", Dec 3, commit 3766457): `GIGGER_COMMISSION = 0` in `src/lib/gig-payments.ts`, plans no longer sell a commission, and the terms say giggers keep 100%. 
- Done for customers in 2.0 (owner: "Yes, add it to 2.0", Dec 3, commit 8c85225): `DEFAULT_POSTER_FEE = 0.10` and `MIN_POSTER_FEE_CENTS = 300` in `src/lib/gig-payments.ts`. Business plans keep 7%, 5% and 3%, now a saving against 10% (30%, 50%, 70%). The $3 minimum holds on every plan, so a small gig still covers Stripe's card fee. The hire dialog and hired page say "Service fee ($3.00 minimum)" when it applies. No migration: the database only checks that the amounts add up.

Example: a $60 job. The customer pays $66, the gigger gets $60, NexGigs gets $6 before Stripe's card fee (about $2.20).

## Still open

- Proposed (not decided): paid plans can no longer sell a lower gigger commission. The research suggests selling tools instead (boosts, Open Today posts, free instant payouts, scheduling, tax export) Business Starter now charges 7% against the free 10% (2.0). Ask the owner before changing any plan, including whether the $3 minimum should apply on business plans.
- Shop sales use their own fee (`SHOP_MARKETPLACE_FEE_BPS`, default 1000 = 10%, in `src/lib/fees.ts`). This decision is about gigs, not the shop.

## Where the code sets gig fees today (change later, not done yet)

Found on `fix/nexgigs-signup-state-error`, Dec 2, 2026:

1. `src/lib/constants.ts`: `PRICING_TIERS` (gigger commission 5%, 3%, 1%; poster fee 7%, 5%, 3%) and `calculateFees()`.
2. `src/lib/actions/payments.ts`, around line 118: `calculateFees(input.agreedPrice, "free", "free")`, always the free tier.
3. `src/lib/subscription-config.ts`: `commission` and `posterFee` per plan, plus feature lines like "3% commission (save 40%)".
4. `src/lib/actions/earnings.ts`, around line 39: hard-coded `giggerCommission = 0.03`, so the earnings screen and CSV export show a fee giggers won't pay.
5. Copy that names the old fees: `src/app/(app)/subscription/page.tsx`, `src/app/(app)/business/page.tsx`, and `src/app/(app)/terms/page.tsx` (whose numbers already disagree with the code). The terms change needs a lawyer's look.

Do this together with platform-ideas.md item 1 (the hire, pay, done, rate loop), since no gig payment is taken yet. Merging and deploying wait on the owner's yes.
