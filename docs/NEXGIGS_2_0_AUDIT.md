# NexGigs 2.0 audit

Audit base: GitHub `BlackSenju/nexgigs` main at `de95dfa12f682c5b6c0855b7a5839b18cba3259a`. Reviewed the master brief, its six supporting documents, and the design archive. The archive's orange and dark palette, Inter typography, and fist mark remain the brand reference. The gig-era storyboard describes marketing concepts and cannot verify current features.

## What the code shows

| Area | Verified on main | Gap against the brief |
| --- | --- | --- |
| Storefront | `/store/[slug]` renders themed sections. Its existing Packages section already queries up to 12 active listings owned by the seller, including products. The editor creates drafts and can publish or unpublish. | Packages have no photos, product-specific grouping, verified stock, or validated fulfillment. The public lookup relies on RLS and can show a draft to its owner on the public URL. The editor tries to iframe that URL even though the app sends frame restrictions. |
| Ownership | `nexgigs_storefronts.user_id` is unique on main. The app checks subscriptions at publish time. Checked-in RLS allows owners to write their own rows, including status. | The application paywall is stricter than the SQL policy. Future moderation needs database-enforced transitions so an owner cannot reverse a suspension directly. |
| Discovery | `/shop` has text and listing-type filters. Listing creation saves product photo URLs, a shipping price, and shipping/meetup choices. `/shop/[id]` shows uploaded photos. | Feed cards use an icon. No city/ZIP/radius search or verified delivery zones. Middleware source declares all `/shop` routes protected, but the production build registered no middleware and served the shop page signed out. |
| Payments | Shop checkout loads the listing price and creates one Stripe card payment for one item. Checkout could omit the seller destination when the seller lacked Connect. The return URL was treated as proof of payment. | No validated fulfillment quote, inventory reservation, persisted shop order, or reliable seller notification. |
| Webhooks | The Stripe route verifies the request signature and handles Connect, gig payments, disputes, and subscriptions. | No shop order reconciliation for payment, expiration, refund, or dispute. No repository evidence of an idempotent shop order ledger. |
| Gigs | `/jobs`, `/jobs/post`, `/gigs`, and messages use their own entities and actions. Paid hiring creates a card authorization and requests capture at completion. | Authorization can expire. The previous escrow and instant-payment claims exceeded what the code supports. |

The connected Supabase project matches the local configuration and reports inactive. Its table metadata request failed. The Vercel connector returned a scope authorization error. The [public landing page](https://nexgigs.com/) was reachable and still showed the old payment copy when inspected. These checks establish source and public-page behavior. They leave deployed commit, RLS, migration history, and payment activity unverified.

## Priorities

1. **P0, payment accuracy and safety.** Remove unsupported claims and URL-derived purchase confirmation. Keep shop checkout in Stripe test mode until the order ledger, fulfillment, and reconciliation are ready. Verify seller account binding before Checkout and use prices from the listing.
2. **P0, route access.** The local build's middleware manifest was empty. The signed-out smoke test loaded the `/jobs`, `/jobs/post`, `/gigs`, and `/shop` page shells. This establishes routing behavior. Verify server actions and database policies independently, then set and test an explicit public/private route matrix before enabling the middleware.
3. **P0, merchant ownership and moderation.** An unmerged storefront branch contains a `nexgigs_businesses` migration and an identity switcher. Its owner policy also permits editing status. Reconcile it with the one-store-per-user model before assigning listings to any business or treating approval as a privilege boundary.
4. **P0, order integrity and privacy.** Require an eligible fulfillment method and available stock. Protect addresses and transition permissions. Treat Stripe events as authoritative for payments after signature verification and reconciliation with a stored order.
5. **P1, buyer discovery.** Distinguish nearby sellers, local delivery eligibility, and shipping destinations. A listed shipping option or seller city alone cannot establish eligibility.

## Current and proposed data map

```text
Current on main
auth.users -> nexgigs_profiles -> Stripe customer and Connect references
auth.users -> nexgigs_storefronts (one row per user, unique public slug)
nexgigs_profiles <- nexgigs_shop_items.seller_id
nexgigs_profiles <- nexgigs_subscriptions.user_id (publish gate)
nexgigs_jobs -> nexgigs_hired_jobs -> Stripe manual-capture PaymentIntent
nexgigs_shop_items -> Stripe Checkout metadata (no app shop order record found)

Proposed
seller + storefront or confirmed business -> catalog listings + fulfillment profiles
shop order -> buyer + seller + currency + totals + policy/fee snapshots
shop order -> line snapshots + inventory reservations
shop order -> private fulfillment/address snapshot + order events
shop order -> unique Stripe Checkout Session and PaymentIntent references
Stripe event -> unique processed event ID + transactional reconciliation
```

| Slice | Routes | Acceptance |
| --- | --- | --- |
| 1A, storefront | Existing `/store/[slug]`, `/dashboard/storefront`, `/shop/[id]`, `/shop/sell` | Photo-led active seller listings, old slugs and item IDs, free basic publishing, owner-only editing, separate owner preview, and database-enforced moderation. |
| 1B, discovery | Existing `/shop` and `/shop/seller/[id]` | Public browsing with authenticated buying and selling, city/ZIP search, 5/10/25/50/100 mile filter, categories and fulfillment filters based on actual listing data. |
| 1C, orders | Existing Stripe routes, proposed `/orders/[id]` and `/business/orders` | One seller per order, stock and quote validated server side, pickup/delivery/shipping eligibility, persisted immutable totals, Stripe events and refunds reconciled once, buyer and seller role checks. |
| 1D, pilot | Existing gigs and marketplace routes | Complete staging test orders for each eligible method. Check mobile, keyboard access, authenticated gigs, support, refunds, and payout reconciliation. |

## Migration and rollout

1. Compare staging or restored schema, grants, and applied versions with Git. Several migration files share date-only version prefixes and the repository lacks a complete baseline schema. Reconcile these before attempting a clean reset or rollout.
2. Use additive migrations with unique versions. Keep existing seller IDs, item IDs, and public slugs. Add nullable listing associations and fulfillment fields first. Backfill only where seller ownership and intended storefront are unambiguous. Leave unmatched listings at their existing URLs and require sellers to confirm fulfillment. Never infer that an existing seller is verified or approved.
3. Add order, line, event, inventory reservation, and private address tables with least-privilege row access. Use integer cents for money, idempotency keys and unique Stripe references, and transactional inventory and order transitions. Preserve historical order snapshots when listings change.
4. Verify counts, ownership, URLs, and old listings before switching reads. Keep both read paths through the backfill. If a release fails, roll back application reads and gate checkout while retaining payment-linked rows for reconciliation. Forward fix any data or policy issue, and validate the fixes against staging before applying them to production.

The commerce slice has no database migration. The later browser alerts slice adds one. Before any live commerce release, confirm the payment and refund responsibilities, sales-tax handling, regulated categories, and the fee schedule.

## Redesign and return visits

- Guest landing introduces gigs, hiring, and shop listings using documentary Milwaukee photography. Sign-in, signup, and verification share one layout. The navigation and dashboard emphasize work, saved items, messages, and updates.
- Saved uses the existing authenticated gig and shop relations. Listings must be active to appear in Saved. The repository does not include the base schema or RPC definitions for favorites and saved jobs, so verify those permissions and data in staging.
- Browser alerts give members a reason to return when an application, hiring decision, or support response needs attention. Device opt-in and opt-out live in Notifications. The initial rollout adds no marketing campaigns or scheduled sends. The existing reengagement email cron is outside this change.
- The notification migration removes permissive policies that granted broad client access to notifications and push subscriptions. It preserves earlier read status and adds an owner-only subscription update policy for upserts. On rollback, retain the new read column and restrictive policies. Disable browser alerts or forward fix any old client that depends on the earlier schema.
- For the pilot, measure whether people reopen a saved item, act on an alert, or complete a gig. Check alert opt-outs alongside return visits before adding more categories of notifications.

## Verification

- Baseline `npm ci` completed from the lockfile with registry access. TypeScript passed. `npm run lint` encountered a conflict with the parent checkout's ESLint plugin. Running ESLint with only this checkout's config passed with one existing `jobIdFilter` dependency warning.
- The first baseline production build was blocked by the sandbox's filesystem and Google Fonts access. There was no test script or checked-in test suite.
- The updated production build passed with local placeholder configuration and the network available for Inter. Scoped lint passed with the existing hook warning. Four checkout tests passed for authentication, malformed input, non-test keys, inactive and self-owned listings, unsupported listing types, unavailable tiers, seller payout binding, and database-derived price and fee.
- The locally built app returned 401 for anonymous checkout and 404 for an unknown storefront. Fixture storefront photos loaded at 390 and 1,280 px. The catalog cards stacked on mobile and aligned side by side on desktop, with no horizontal overflow at either width. The gigs route smoke verified the signed-out page shells.
- Browser fixtures confirmed mobile email validation and sign-in, dashboard navigation, saving a listing, rendering saved gigs and products together, and alert registration and removal after explicit browser consent. The landing photograph loaded at desktop and mobile widths without horizontal overflow.
- The notification migration ran twice in local Postgres against the previous checked-in schema. It preserved read state, allowed owner updates, and blocked other accounts and anonymous clients from accessing the tested rows. Three notification tests passed for the endpoint allowlist, targeting, and same-origin notification clicks.
- Real Stripe test payments, live push delivery, and checks against the applied Supabase schema require a functioning staging backend. The recorded checkout checks use local fixtures.
