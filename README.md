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
| `/shop/[id]/fulfillment` | A seller's pickup, delivery, shipping and stock settings for one product |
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

The current shop checkout accepts Stripe test keys for digital, service and experience listings, and for products with pickup, local delivery or shipping turned on. Use a test connected account created through NexGigs onboarding, with transfers and payouts enabled. Set `SHOP_CHECKOUT_RETURN_ORIGIN` for a preview server. Local checkout returns to `http://localhost:3000` by default.

Set `SHOP_MARKETPLACE_FEE_BPS` to configure the proposed marketplace fee. The test default is 1,000 basis points, or 10%.

### Order ledger

Each checkout saves an order before Stripe is called. The [order ledger migration](supabase/migrations/20261202000000_shop_order_ledger.sql) computes totals and the fee in cents. Each order has one seller and one line. Stripe returns the buyer to `/orders/[id]`, which shows only what webhooks have confirmed. The seller can open the same page once the order is paid. Browsers cannot write orders. Buyers read only their own orders, and sellers read only paid orders.

| Stripe event | Order change |
| --- | --- |
| `checkout.session.completed` (paid), `checkout.session.async_payment_succeeded` | Paid, if amount, currency and session match. Otherwise the order is flagged for review and the team is alerted. |
| `checkout.session.async_payment_failed`, `checkout.session.expired` | Failed or expired, if still unpaid |
| `charge.refunded` | Partly refunded or refunded, from the cumulative amount |
| `charge.dispute.created`, `charge.dispute.closed` | Dispute open, won or lost |
| `refund.failed`, `refund.updated` (status failed) | A refund made from NexGigs that the buyer's bank sent back: the refund is marked failed and taken off the refunded total, the order is flagged for review, and the team, buyer and seller are told |

Each event ID changes an order at most once, so resent events are acknowledged and skipped. A refund or dispute that arrives before its payment gets a 503, so Stripe sends it again later. Money collected after an order closed still marks it paid, and raises an alert for review.

To test locally, apply the migration to a development database, set `SUPABASE_SERVICE_ROLE_KEY`, and forward events with the Stripe CLI. Put the printed signing secret in `STRIPE_WEBHOOK_SECRET`:

```sh
stripe listen --forward-to localhost:3000/api/stripe/webhook --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired,charge.refunded,charge.dispute.created,charge.dispute.closed,refund.failed,refund.updated,account.updated
```

Pay with card `4242 4242 4242 4242`, then refund from the Stripe dashboard. Run `stripe events resend <event id>` and the order should not change again. Card `4000 0000 0000 0259` opens a dispute. Hosted webhook endpoints need the same event list.

### Pickup, delivery and shipping

The [fulfillment migration](supabase/migrations/20261203000000_shop_fulfillment.sql) gives each product its own settings, edited at `/shop/[id]/fulfillment`. The buyer picks a method and a quantity from 1 to 10, and sees the total before paying. The database checks each choice while it holds a lock on the listing:

| Method | Rule |
| --- | --- |
| Pickup | The seller's private pickup spot. The buyer sees it on the order page only once paid, and not while the payment is under review, after a full refund or a lost dispute. The listing shows only the seller's city, and offers pickup only once a spot is saved. |
| Local delivery | The buyer's ZIP centre, or their city if the ZIP is unknown, must be within the listing's radius (1 to 50 miles) of the seller's city centre. Centre to centre, so an address near the edge can land slightly over or under. The seller delivers. |
| Shipping | One flat rate per order, to the 50 states and DC. The seller ships. |

Delivery and shipping addresses are stored apart from the order. Only the buyer can read one, and the seller while the order is paid (not under review or fully refunded). The NexGigs fee is charged on the item price, not on delivery or shipping.

Stock is optional per listing. Checkout holds the units, and returns them if the payment fails, the checkout expires or the order is cancelled. Units held by a checkout with no Stripe event go back 10 minutes after its expiry, the next time someone tries to buy. A new checkout for the same item cancels the buyer's earlier unpaid ones and expires their Stripe sessions, so changing the quantity doesn't hold stock twice. If the total changed since the page loaded (the seller edited a price or fee), the new order is cancelled and the buyer is asked to refresh. Refunds don't restock; a seller cancelling an unfulfilled order does. A payment that arrives after its checkout closed takes the units again, or flags the order for review if they were sold meanwhile.

Existing product listings keep their wizard choice. "Local Pickup", "Meetup" and "Ship or Meetup" allow pickup; "Shipping" and "Ship or Meetup" allow shipping. Their sellers still need to save a pickup spot before pickup can be bought.

### Managing orders

`/orders` lists a member's purchases and, under Sales, their paid orders. On an order page ([seller actions migration](supabase/migrations/20261207000000_shop_order_seller_actions.sql)) the seller marks it shipped, picked up or done; refunds part or all of it; or cancels it before fulfilling, which refunds what's left and puts held stock back. Refunds reverse the seller's share and return the NexGigs fee on the refunded part. Each refund is asked for once per form, so a retry after a network error never refunds twice. Nothing changes while a payment is disputed or under review.

The [messages and reviews migration](supabase/migrations/20261208000000_shop_order_messages_reviews.sql) adds:

- **Messages about an order.** "Message the seller" (or buyer) opens `/messages?order=<id>` in the one conversation the two of them share, with a first line naming the order. `/messages?conversation=<id>` opens a chat; `/messages?to=<member id>` opens yours with that member, or offers to start one (nothing is created until you click). Conversations are started by database functions, and a new message updates the preview and the other person's unread count by trigger. Only the two people in a conversation can post in it.
- **Reviews.** The buyer rates a fulfilled order from 1 to 5 stars, with an optional comment, and can change it for 90 days after fulfilment. Reviews show on the listing and the seller's shop with the reviewer's first name and initial only. They are separate from gig ratings. Fully refunded or disputed orders can't be reviewed.

Still to come: tracking numbers, seller replies to reviews, and sales tax, which is not collected (`tax_cents` stays 0 until a tax approach is approved).

## Design and return visits

NexGigs uses Inter, warm charcoal surfaces, and the existing orange mark. The landing and account pages show the [Milwaukee Public Market photograph by Jeramey Jannene](https://commons.wikimedia.org/wiki/File:Milwaukee_Public_Market_Interior.jpg), resized and cropped in the layout under [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).

The dashboard links to Saved, Inbox, My gigs, and Notifications. Saving a gig or listing gives members a place to pick up later. Browser alerts are opt-in per device in Notifications and link back to the relevant application, hiring, or support page. Configure matching VAPID keys and a running service worker before testing delivery. Apply the [notification access migration](supabase/migrations/20261118000000_scope_notification_access.sql) to staging first, then check owner access, registration, opt-out, and delivery on a supported browser.
