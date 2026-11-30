# NexGigs

NexGigs is a local gig and seller marketplace. The app uses Next.js 14, React, TypeScript, Tailwind, Supabase, Stripe Connect, and a PWA service worker.

## Local setup

1. Install Node.js 22 and run `npm ci`.
2. Copy `.env.local.example` to `.env.local`. Set the Supabase URL and anonymous key for a development project with the NexGigs schema. Set the service role key only for server features that require it. Fill in optional integrations as needed.
3. Run `npm run dev` and open [http://localhost:3000](http://localhost:3000).

The checked-in SQL contains incremental migrations. A blank Supabase project also needs the base profiles, jobs, shop, and supporting tables. Verify the migration history and resolve duplicate migration version prefixes before using these files to build a new database.

## Main routes

| Route | Purpose |
| --- | --- |
| `/jobs`, `/jobs/post`, `/gigs` | Browse, post, and manage gigs |
| `/shop`, `/shop/[id]`, `/shop/sell` | Browse, view, and create listings |
| `/shop/seller/[id]`, `/store/[slug]` | Seller profile and branded storefront |
| `/orders/[id]` | Shop order status for its buyer, and for its seller once paid |
| `/saved`, `/notifications` | Saved gigs and listings, recent updates, and browser alert settings |
| `/dashboard/storefront`, `/business` | Storefront editor and business tools |
| `/api/stripe/connect`, `/api/stripe/webhook` | Payout onboarding and Stripe events |

## Checks

```sh
npm run lint
npx tsc --noEmit
npm run build
node --test tests/*.test.cjs
```

The production build fetches Inter and generates PWA worker files in `public/`. For a checkout regression check, the Node tests replace Supabase and Stripe with local fixtures.

## Shop payments

The current shop checkout accepts Stripe test keys for existing digital, service, and experience listings. Use a test connected account created through NexGigs onboarding, with transfers and payouts enabled. Set `SHOP_CHECKOUT_RETURN_ORIGIN` for a preview server. Local checkout returns to `http://localhost:3000` by default.

Set `SHOP_MARKETPLACE_FEE_BPS` to configure the proposed marketplace fee. The test default is 1,000 basis points, or 10%.

### Order ledger

Each checkout saves an order before Stripe is called. The [order ledger migration](supabase/migrations/20261202000000_shop_order_ledger.sql) computes totals and the fee in cents. Each order has one seller and one line. Stripe returns the buyer to `/orders/[id]`, which shows only what webhooks have confirmed. The seller can open the same page once the order is paid. Browsers cannot write orders. Buyers read only their own orders, and sellers read only paid orders.

| Stripe event | Order change |
| --- | --- |
| `checkout.session.completed` (paid), `checkout.session.async_payment_succeeded` | Paid, if amount, currency and session match. Otherwise the order is flagged for review and the team is alerted. |
| `checkout.session.async_payment_failed`, `checkout.session.expired` | Failed or expired, if still unpaid |
| `charge.refunded` | Partly refunded or refunded, from the cumulative amount |
| `charge.dispute.created`, `charge.dispute.closed` | Dispute open, won or lost |

Each event ID changes an order at most once, so resent events are acknowledged and skipped. A refund or dispute that arrives before its payment gets a 503, so Stripe sends it again later. Money collected after an order closed still marks it paid, and raises an alert for review.

To test locally, apply the migration to a development database, set `SUPABASE_SERVICE_ROLE_KEY`, and forward events with the Stripe CLI. Put the printed signing secret in `STRIPE_WEBHOOK_SECRET`:

```sh
stripe listen --forward-to localhost:3000/api/stripe/webhook --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,charge.refunded,charge.dispute.created,charge.dispute.closed,account.updated
```

Pay with card `4242 4242 4242 4242`, then refund from the Stripe dashboard. Run `stripe events resend <event id>` and the order should not change again. Card `4000 0000 0000 0259` opens a dispute. Hosted webhook endpoints need the same event list.

Still to come: pickup, local delivery, shipping, private addresses and stock (physical products stay unbuyable until then); a seller order list and refunds inside NexGigs; and sales tax, which is not collected (`tax_cents` stays 0 until a tax approach is approved).

## Design and return visits

NexGigs uses Inter, warm charcoal surfaces, and the existing orange mark. The landing and account pages show the [Milwaukee Public Market photograph by Jeramey Jannene](https://commons.wikimedia.org/wiki/File:Milwaukee_Public_Market_Interior.jpg), resized and cropped in the layout under [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).

The dashboard links to Saved, Inbox, My gigs, and Notifications. Saving a gig or listing gives members a place to pick up later. Browser alerts are opt-in per device in Notifications and link back to the relevant application, hiring, or support page. Configure matching VAPID keys and a running service worker before testing delivery. Apply the [notification access migration](supabase/migrations/20261118000000_scope_notification_access.sql) to staging first, then check owner access, registration, opt-out, and delivery on a supported browser.
