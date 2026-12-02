# Launch status

Everything under "Found" was seen by a Claude session on Dec 2, 2026 and may have changed. Recheck before acting on it.

## Owner's goal

Decided (owner, Dec 2, 2026): "we need to be able to have a waiting list, the sign up list for the Founding 100, and making sure that has some type of connection to the Google Play so that they can become testers for the app." They want to know how far out launch is.

## The 5 launch blockers (found)

1. Live database: the live Supabase project is paused (free tier, paused for low activity), so sign-up and login on nexgigs.com can't work. Unpausing is the owner's to do. It pauses again after a quiet week unless the plan is upgraded.
2. Merge 2.0: the new look, shop search and orders, safety tools, profile photos and Founding 100, plus 21 database migrations, are only on staging. Merge after one real test order on staging, on the owner's yes.
3. Gig payments: hiring creates a manual-capture card authorization that can expire before a long job ends. Fix it, or change the "money held until done" wording on the site and in marketing.
4. Landing spot: the sign-up action and the Android app's start URL still go to `/dashboard`, not the new 2.0 home. This is also the "signed-in users get sent away from the new home page" report.
5. Founding perks: the Founding page promises a Founding badge and 6 months free. Neither is in the code yet.

Can wait until after launch: Regulars, a quarterly quality badge, flat-price errands, and the Coming Soon screens (but hide those, see platform-ideas.md item 6).

## Founding 100 and waitlist (found)

On branch `feat/nexgigs-founders` (3 commits on top of main, separate from the 2.0 stack). Works on a preview, not on production. Its migration has only run on staging.

- `/founders` page: the first 100 people with ZIP codes starting 530, 531 or 532 become founders. Everyone else joins the waitlist.
- Android founders give the email they use for Google Play.
- Admin Founders tab: copies those emails for the Play closed test list, then emails them the opt-in link.
- Referral codes and unsubscribe are included.
- Emails send from `onboarding@resend.dev` unless `EMAIL_FROM` is set. Whether a verified sending domain exists is unconfirmed, so test that welcome and Play emails reach outside inboxes.
- The branch edits the old `src/app/page.tsx`. Rebase onto 2.0, where the home page is `src/app/(app)/page.tsx`.
- Open: the owner hasn't answered whether to put the Founding 100 page live once the database is unpaused. That means merging it, running its migration on the live database and redeploying.

## Google Play (found)

- App `com.nexgigs.app`, a TWA (targetSdk 35, versionCode 8), in the "NexPaths" developer account.
- Apr 30, 2026: Google refused production access. It needs a new 14-day closed test with at least 12 testers who stay opted in. The clock starts when the 12th founder opts in.
- Deadline: declare trader status in Play Console by Feb 1, 2027, or the apps are removed. That's the owner's to do.
- Android colors from the off-white theme need a new app build.

## Rough timeline

At least 3 weeks from a Play launch, mostly because of the 14-day closed test after the blockers above are cleared.
