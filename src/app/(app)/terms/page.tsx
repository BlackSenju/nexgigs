import { BackButton } from "@/components/ui/back-button";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Terms of Service | NexGigs",
  description: "The rules for using NexGigs, including payments, fees, cancellations and refunds.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-4">
      <BackButton fallbackHref="/" />
      <h1 className="text-2xl font-bold text-foreground mb-6">Terms of Service</h1>
      <div className="space-y-4 text-zinc-300 text-sm leading-relaxed">
        <p className="text-zinc-400">Last updated: December 22, 2026</p>

        <h2 className="text-lg font-bold text-foreground mt-6">1. Agreement to Terms</h2>
        <p>By accessing or using NexGigs (&quot;the Platform&quot;), you agree to be bound by these Terms of Service. If you do not agree to these terms, do not use the Platform.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">2. Platform Description</h2>
        <p>NexGigs is a marketplace platform that connects people seeking services (&quot;Posters&quot;) with independent service providers (&quot;Giggers&quot;). NexGigs does NOT employ, supervise, control, or endorse any Gigger. All Giggers are independent contractors operating their own businesses.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">3. User Eligibility</h2>
        <p>You must be at least 18 years old to use NexGigs. By creating an account, you represent that you are at least 18 years of age and have the legal capacity to enter into these terms.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">4. Account Responsibilities</h2>
        <p>You are responsible for maintaining the security of your account credentials. You agree to provide accurate, current, and complete information. You may not create multiple accounts, impersonate others, or use the Platform for any illegal purpose.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">5. Prohibited Activities</h2>
        <p>Users may NOT:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>Post jobs or sell items involving illegal goods or services</li>
          <li>Harass, threaten, or discriminate against other users</li>
          <li>Attempt to circumvent the Platform&apos;s payment system (no off-platform payments)</li>
          <li>Post misleading, fraudulent, or deceptive content</li>
          <li>Scrape, crawl, or collect data from the Platform</li>
          <li>Use the Platform to distribute malware or spam</li>
          <li>Create fake reviews or manipulate ratings</li>
          <li>Sell pirated, counterfeit, or stolen goods</li>
          <li>Post adult content or services</li>
          <li>Engage in money laundering or financial fraud</li>
        </ul>

        <h2 className="text-lg font-bold text-foreground mt-6">6. Payments and Fees</h2>
        <p><strong className="text-foreground">Job payments:</strong> The Poster pays the agreed price and their service fee through Stripe when hiring. It is paid out to the Gigger when the job is done: when the Poster confirms completion, or 3 days after the Gigger marks the job done if the Poster neither confirms nor reports a problem. If either party cancels before the job is marked done, the Poster is refunded in full. Problems reported after that are reviewed by NexGigs, which decides whether the Gigger is paid or the Poster refunded.</p>
        <p><strong className="text-foreground">Platform fees:</strong> Giggers pay no commission and keep 100% of the agreed gig price. Posters pay a service fee on top of the gig price: 10% without a business plan, 7% on Business Starter, 5% on Business Growth and 3% on Enterprise, with a $3 minimum per hire.</p>
        <p><strong className="text-foreground">Shop sales:</strong> A 10% commission is charged on all shop transactions.</p>
        <p><strong className="text-foreground">Subscriptions:</strong> Paid subscriptions are billed monthly through Stripe. You may cancel at any time on the Subscription page, and you keep your plan until the end of the month you paid for. No refunds for partial months. If you switch to a pricier plan it starts right away and you pay the difference for the rest of the month; a cheaper plan starts when the month you paid for ends. If a payment fails, your plan stays on for 7 days so you can fix it. After that its features pause until the payment goes through. If you cancel while a payment is late, your plan ends right away and you are not charged for that month.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">7. Taxes</h2>
        <p>Giggers are independent contractors and are solely responsible for reporting and paying all applicable taxes on their earnings. NexGigs will provide 1099-NEC forms (via Stripe) to users earning $600 or more in a calendar year, as required by IRS regulations.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">8. Dispute Resolution</h2>
        <p>If a dispute arises between a Poster and a Gigger, users should first attempt to resolve it through in-app messaging. If unresolved, either party may request NexGigs mediation. NexGigs&apos; decision in mediation is final. For payment disputes, Stripe&apos;s dispute process applies.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">9. No-Shows and Reports</h2>
        <p>Users who no-show, abandon jobs, or stop responding may be reported to NexGigs. We review reports privately and may suspend or terminate accounts that break these terms.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">10. Limitation of Liability</h2>
        <p>NexGigs is a marketplace platform ONLY. We are NOT liable for:</p>
        <ul className="list-disc pl-5 space-y-1">
          <li>The quality, safety, or legality of services performed</li>
          <li>The accuracy of user profiles, skills, or credentials</li>
          <li>Any damages, injuries, or losses resulting from gig services</li>
          <li>Any disputes between users</li>
          <li>Lost, stolen, or damaged property during service delivery</li>
        </ul>
        <p>Users hire service providers at their own risk. NexGigs does not currently run background checks on Giggers. We strongly recommend hiring ID-verified Giggers for in-person services.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">11. Intellectual Property</h2>
        <p>Users retain ownership of content they create and upload (portfolio items, job descriptions, shop products). By posting content on NexGigs, you grant us a non-exclusive license to display that content on the Platform.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">12. Account Termination</h2>
        <p>NexGigs reserves the right to suspend or terminate accounts that violate these terms, engage in fraudulent activity, or are repeatedly reported for no-shows or abandoned jobs. Users may delete their account at any time through Settings.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">13. Modifications</h2>
        <p>We may update these terms at any time. Continued use of the Platform after changes constitutes acceptance. We will notify users of significant changes via email or in-app notification.</p>

        <h2 className="text-lg font-bold text-foreground mt-6">14. Contact</h2>
        <p>For questions about these terms, contact us at <strong className="text-accent-ink">dev@nexgigs.com</strong>.</p>

        <p className="text-zinc-500 mt-8 pt-4 border-t border-line">NexGigs. Milwaukee, WI.</p>
      </div>
    </div>
  );
}
