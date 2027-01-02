# Launch status

Everything under "Found" was seen by a Claude session on Dec 2, 2026 and may have changed. Recheck before acting on it. Updated late on Dec 2 after #29, #30 and #32 went live.

Later on Dec 2 (owner's choices):
- #36 (live chat updates, with its live database change) and #38 (install card) went live.
- The whole 2.0 release now sits on the top branch `fix/nexgigs-2-messages` (#37), including #11, #31 and these docs.
- Staging is on again and used for testing.
- A release plan and rehearsal are done:
  - The live database has no drift.
  - Its data passes the new rules.
  - The 2.0 migrations, run in order on a copy of its schema, ended exactly like staging.
- Item 3 below is out of date: #35 (on 2.0) charges the hirer at hire and pays the gigger out when the job is confirmed done.
- Item 5 is built and tested on staging. It goes live with 2.0.
- Item 4 is fixed on 2.0 (owner chose the home page, Dec 2): sign-up, sign-in and the Google/email return page land on `/` (`AFTER_SIGN_IN` in `src/lib/route-access.ts`). The Android start URL is `/` too, which reaches phones only with the next Play build (1.0.8). New Google sign-ups get their profile from `src/lib/ensure-profile.ts`, which the home page and the dashboard both call.

## Owner's goal

Decided (owner, Dec 2, 2026): "we need to be able to have a waiting list, the sign up list for the Founding 100, and making sure that has some type of connection to the Google Play so that they can become testers for the app." They want to know how far out launch is.

## The 5 launch blockers (found)

1. Live database: done for now. With the owner's yes, the live Supabase project (`nexgigs`) was turned back on Dec 2. To stay within the free plan's 2 active projects, staging (`nexgigs-staging`) was paused. The free plan pauses a project again after a quiet week unless it's upgraded to Pro. Only the Founding 100 table was added to the live database. The 2.0 migrations are still not there.
2. Merge 2.0: the new look, shop search and orders, safety tools and profile photos, plus 21 database migrations, are only on staging, and staging is paused. Testing there again means pausing the live project (which stops founder sign-ups) or moving Supabase to Pro. Merge after one real test order on staging, on the owner's yes. The Founding 100 is no longer part of this: it went live on its own (#29).
3. Gig payments: hiring creates a manual-capture card authorization that can expire before a long job ends. The live site no longer says money is held (#32 changed it to "card payments through Stripe, charged when the job is confirmed done"), but the payment flow itself is unchanged, and the "How it works" video still makes the old claim (see marketing-motion.md).
4. Landing spot: the sign-up action and the Android app's start URL still go to `/dashboard`, not the new 2.0 home. This is also the "signed-in users get sent away from the new home page" report.
5. Founding perks: built in draft PR #34 (on 2.0), not live. Same confirmed email links automatically, and admins can link a different email. The badge shows on profiles, shop, storefront, gig and listing cards, and messages. The founder picks Pro Gigger or Business Starter in Settings and can switch once in 30 days. Still to do: apply migration `20261215000000_founder_perks.sql` (needs a test database first, then the owner's yes for prod), and set `NEXGIGS_LAUNCH_DATE` in Vercel once launch day is picked. Until then the free plan has no end date. It ships with 2.0.

Can wait until after launch: Regulars, a quarterly quality badge, flat-price errands, and the Coming Soon screens (but hide those, see platform-ideas.md item 6).

## Founding 100 and waitlist (found)

Done: live at nexgigs.com/founders since Dec 2, 2026 (#29, merged to main with the owner's yes). Its migration (`founding_100`, table `nexgigs_founders`) ran on the live database. A test sign-up was checked end to end and then deleted. 0 sign-ups so far.

- `/founders` page: the first 100 people with ZIP codes starting 530, 531 or 532 become founders. Everyone else joins the waitlist.
- Google Play hand-off is automatic: the welcome email and thank-you screen ask Android founders to join the open Google Group `nexgigs-testers@googlegroups.com`. That group is the tester list for the Alpha closed track, so nobody pastes emails into Play.
- Admin Founders tab: sends the Play invite email (join the group, become a tester, install, keep it 14 days). "Copy Google accounts" stays as a backup.
- Referral codes and unsubscribe are included.
- Emails send from `onboarding@resend.dev` unless `EMAIL_FROM` is set in Vercel (see `src/lib/email.ts`). The Vercel connector can't read env vars, so whether it's set is unconfirmed. Check that welcome and Play emails reach outside inboxes.
- The home page, navbar and signed-out sidebar now point to `/founders` (#32).
- When 2.0 merges, carry this across to the 2.0 home page `src/app/(app)/page.tsx` (see CLAUDE.md).

## Google Play (found)

- App `com.nexgigs.app`, a TWA, in the "NexPaths" developer account. Now targetSdk 36, versionCode 9, version 1.0.7 (#30). Google approved 1.0.7 on the main closed track on Dec 2, and it's live for those testers. The Alpha closed track takes its testers from the `nexgigs-testers` group; 1.0.7 was submitted for review there on Dec 2.
- Open: whether testers on both closed tracks count toward the 12. Check in Play Console.
- Apr 30, 2026: Google refused production access. It needs a new 14-day closed test with at least 12 testers who stay opted in. The clock starts when the 12th founder opts in.
- Deadline: declare trader status in Play Console by Feb 1, 2027, or the apps are removed. That's the owner's to do.
- Build 1.0.8 (code 10) is ready to sign, not uploaded (Jan 1, 2027). It brings the Connected N icon and opening picture, four long-press shortcuts, the off-white colors and the `/` start page to phones. 1.0.7 on testers' phones still has the fist icon, dark colors and opens on `/dashboard`. Steps for signing and upload: `android-app/README.md`. Not seen on a real phone yet.

## Rough timeline

At least 3 weeks from a Play launch, mostly because of the 14-day closed test after the blockers above are cleared.
