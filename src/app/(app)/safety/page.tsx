"use client";

import Link from "next/link";
import { AlertTriangle, Ban, CreditCard, Flag, MessageSquare, Phone, Shield, ShieldCheck, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";

/**
 * Only what NexGigs actually does today (plan item 3 in
 * docs/plans/platform-ideas.md). Before 2.0 this page listed features that
 * never existed; add a card only once its feature works.
 * tests/safety-page.test.cjs guards this.
 */
const SAFETY_FEATURES = [
  {
    icon: ShieldCheck,
    title: "ID check",
    description: 'Members can verify their ID with Persona, using a government ID and a selfie. Verified members show an "ID verified" badge on their profile.',
    link: { href: "/settings", label: "Verify your ID in Settings" },
  },
  {
    icon: Flag,
    title: "Report anything",
    description: "Every profile, gig, chat message, listing and order has a Report button. Reports go to the NexGigs team for review.",
  },
  {
    icon: Ban,
    title: "Block",
    description: "Block someone and you can't message each other or buy from each other, and you won't see each other's listings.",
    link: { href: "/settings/blocked", label: "People you've blocked" },
  },
  {
    icon: CreditCard,
    title: "Pay only through NexGigs",
    description: "Gigs and shop orders are paid through Stripe's secure checkout. On a gig, the gigger is paid once the job is confirmed done, and you can report a problem within 3 days of it being marked done. Never pay anyone outside NexGigs; if someone asks you to, report it.",
  },
  {
    icon: MessageSquare,
    title: "Keep it in NexGigs messages",
    description: "Chat in the app, so there's a record if something goes wrong. You can report any single message.",
  },
  {
    icon: Star,
    title: "Honest reviews",
    description: "After a paid gig, you both review each other. Reviews stay hidden until you've both left one, or 14 days pass, so nobody writes theirs in reply to the other's.",
  },
];

export default function SafetyPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-4">
      <BackButton fallbackHref="/profile/me" />
      <div className="flex items-center gap-3 mb-2">
        <Shield className="w-6 h-6 text-accent-ink" />
        <h1 className="text-xl font-bold text-foreground">Safety Center</h1>
      </div>
      <p className="text-sm text-zinc-400 mb-6">
        Here&apos;s what NexGigs does to keep you safe, and what you can do.
      </p>

      {/* Emergency */}
      <div className="p-4 rounded-xl bg-brand-red/10 border border-brand-red/30 mb-6">
        <h2 className="text-base font-bold text-brand-red flex items-center gap-2">
          <AlertTriangle className="w-5 h-5" /> Emergency?
        </h2>
        <p className="mt-1 text-sm text-zinc-300">
          If you&apos;re in immediate danger, call 911 first. Then report what happened in the app so our team can act on
          the account.
        </p>
        <a href="tel:911" className="inline-block mt-3">
          <Button variant="danger">
            <Phone className="w-4 h-4 mr-1" /> Emergency — Call 911
          </Button>
        </a>
      </div>

      {/* Safety features */}
      <div className="space-y-4">
        {SAFETY_FEATURES.map((feature) => (
          <div
            key={feature.title}
            className="p-4 rounded-xl bg-card border border-line flex gap-3"
          >
            <div className="w-10 h-10 rounded-lg bg-brand-orange/10 flex items-center justify-center flex-shrink-0">
              <feature.icon className="w-5 h-5 text-accent-ink" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">{feature.title}</h3>
              <p className="mt-0.5 text-sm text-zinc-400">{feature.description}</p>
              {feature.link && (
                <Link href={feature.link.href} className="mt-1 inline-block text-sm font-medium text-accent-ink hover:underline">
                  {feature.link.label}
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
