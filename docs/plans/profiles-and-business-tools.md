# Profiles and business tools (20 items)

Decided (owner, Dec 2, 2026): "Add to the plan", in answer to whether these gaps should go into the build plan. So all 20 are on the plan. The before or after launch split, the steps and the twists are Claude's proposals. Nothing here is built yet.

The owner's question (Dec 2): can people show off what they do, sell or build, post videos or business updates, and what's missing for giggers, people posting jobs and people running a business.

Code references point to `fix/nexgigs-signup-state-error` at a528879. "Plan item N" means an item in platform-ideas.md; these don't repeat those. The full write-up with sources is in the owner's project files (`NexGigs_Profiles_and_Business_Tools_Gaps.md`), and the same list is in the owner's Claude Doc "NexGigs 2.0 Platform Ideas Build Plan".

## What exists (found Dec 2, 2026)

- Giggers: public profile (`src/app/(app)/profile/[id]/page.tsx`) with About, skills and years, portfolio, last 10 reviews, ID verified badge. Portfolio upload (`uploadPortfolioItem`, `src/lib/actions/uploads.ts`) takes images and MP4/WebM/MOV up to 10 MB. Avatar and banner upload (`src/lib/actions/profile-images.ts`, 5 MB) is 2.0 only.
- Posters: 5-step post form, bids are an amount plus a message (`applyToJob`), Accept and Reject, Instant Match, bulk post and bulk accept.
- Businesses: storefront at `/store/[slug]` (`src/lib/actions/storefronts.ts`) with hero, packages, about, how it works, photos, FAQs, contact, social links, service areas. Shop listings in 5 types (`src/lib/actions/shop.ts`), photos only. Orders, fulfillment, refunds and order reviews on 2.0.
- No posts or updates feature for anyone. Shop listings take no video.

## Before launch

1. Verified work in the portfolio. Found: `nexgigs_portfolio` has `before_url`, `job_id`, `is_verified`, `poster_verified_at`, and no screen uses them. Steps: before photo on upload, link an item to a finished NexGigs job, the hirer confirms it, show a "Done on NexGigs" tag. Overlaps plan items 1 (finish photo) and 9 (work reels): this is the profile side of the same data.
2. License and certificate badges. Found: `nexgigs_skills` has `is_licensed`, `license_number`, `license_verified`, `is_certified`, `certification_name`; the Settings skill form only takes name, category and years. Steps: add the fields to the form, check against the state license lookup before showing "Licensed", match it to the existing "requires license" flag on job posts.
3. Price list and service area on profiles. Found: no rate, price or travel radius on profiles. Steps: hourly rate or a few fixed-price services, and how far they travel. Overlaps plan items 11 (Instant Book uses the same flat prices) and 13 (its "short price list"): build it once here and let both use it.
4. Make the paid business tools work, or hide them. Found: the talent pool page works but `saveToTalentPool` has no caller, so it's always empty. Analytics and Invoices read `nexgigs_hired_jobs`, which never fills until plan item 1 ships; `getInvoiceData` is unused. `business/page.tsx` still lists talent pool and analytics as "coming soon". Steps: a Save button on profiles and applicants, fix the plan wording, finish analytics and invoices with plan item 1 or hide them under plan item 6.
5. Follow button. Found: `toggleFollow`, `getFollowers` and `nexgigs_follows` exist with no button; `followers_count` is unused. Steps: Follow on profiles and storefronts. Needed before items 13 and plan item 10 can reach anyone.

## After launch

6. Intro video. One 30 to 60 second clip pinned at the top of the profile, recorded in the app, with auto captions. Upload already takes video.
7. Regular jobs and an "Open to work" mode. Decided (owner, Dec 2, 2026): "Gigs only for launch". Later idea, not approved to build: a light "Hiring" board for part-time roles from verified local businesses, free for job seekers, paid by businesses, and NexGigs never hires or pays wages. Lawyer review first (possible employment agency licensing if job seekers are charged, fake job scams, fair hiring wording in posts, background check rules). If it's built: an open-to-work switch, weekly availability, past NexGigs jobs plus a short work history, and job alerts (`nexgigs_job_alerts` exists, unused).
8. Pick a time inside the job. Found: `proposeSchedule`, `confirmSchedule`, `rescheduleJob` in `src/lib/actions/scheduling.ts` have no screen. Steps: poster proposes, gigger confirms, both get a calendar file and a reminder. Shares its engine with plan item 11.
9. Screening questions. Two or three yes or no questions on a job post ("Do you have a truck?"), required ones hide applicants who answer no. Twist: the AI post helper suggests them from the description.
10. Shortlist and quick replies. Star or tag applicants, sort by rating and distance, one-tap replies like "Can you send a photo of similar work?".
11. Invite a gigger to bid. "Invite to this job" from a profile or the talent pool.
12. Photos on applications. One or two photos of similar work with a bid. Messages photos are plan item 12.
13. Business updates, offers and events. A photo or short video with a Book, Order or Claim button; offers expire, events have a date; shows on the storefront and to followers. Twist: offers redeem only through a NexGigs booking or order, so the owner sees which post brought in money. Plan item 10 (Open Today) is the gigger version.
14. Reply to reviews. A public owner reply under each review, on profiles and shops.
15. Insights. Profile, storefront and listing views, clicks to book or message, which posts and listings got orders, where visitors came from. Twist: count paid bookings and orders, not just views. Job views are already tracked (`trackJobView`).
16. Customer list and rebook. Everyone who booked or bought, with notes, last visit and one-tap rebook. Overlaps Regulars (still waiting on a decision in platform-ideas.md); build them together if Regulars is approved.
17. Quotes, deposits and invoices for service businesses. Quote in chat, customer accepts, deposit held, invoice at the end. Overlaps plan item 12 ("Send a quote").
18. Video on shop listings. One short clip per listing.
19. Team seats. Staff logins and who's on which job. Found: `nexgigs_businesses` is unused; multi-identity work is on the unmerged `feat/storefronts-phase-1` branch.
20. AI front desk (later). Auto-replies to "is this available" and booking questions when the owner is busy. After messaging is solid.

Ask the owner before building any item.
