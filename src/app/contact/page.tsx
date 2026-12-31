import Link from "next/link";
import { Phone, Mail, MessageSquare, Clock, Shield } from "lucide-react";
import { ConnectedN } from "@/components/layout/connected-n";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Contact NexGigs | Milwaukee",
  description: "Call, email or message the NexGigs team in Milwaukee with questions, support requests or partnership ideas.",
  path: "/contact",
});

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-line">
        <div className="max-w-4xl mx-auto px-4 py-6">
          <Link href="/" className="inline-flex items-center gap-2 text-xl font-bold">
            <ConnectedN /> NexGigs
          </Link>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-12">
        <h1 className="text-3xl sm:text-4xl font-bold text-foreground">Contact NexGigs</h1>
        <section id="developer" aria-labelledby="developer-heading" className="mt-6 border-l-4 border-accent pl-5">
          <h2 id="developer-heading" className="text-xl font-bold">Built in Milwaukee by Jevaun Clark</h2>
          <p className="mt-2 max-w-prose leading-7 text-fg-muted">
            NexGigs helps neighbors find each other for local work. You can post a job, find a gig or sell a service in the Milwaukee area.
          </p>
          <p className="mt-2 max-w-prose leading-7 text-fg-muted">
            The Android app opens the same web app you use at nexgigs.com.
            On iPhone, open NexGigs in Safari, tap Share and choose Add to Home Screen.
          </p>
          <p className="mt-3 text-sm text-fg-muted">
            Found a problem? Tell us what happened and which device you used.
            {" "}<Link href="/privacy" className="font-semibold text-accent-ink underline">Privacy policy</Link>
          </p>
        </section>

        {/* Contact Methods Grid */}
        <div className="mt-10 grid sm:grid-cols-2 gap-4">
          {/* Phone */}
          <a href="tel:+14144360807" className="p-6 rounded-xl border border-line bg-card hover:border-brand-orange/50 transition-colors">
            <Phone className="w-5 h-5 text-accent-ink" />
            <h3 className="mt-3 text-sm font-bold text-foreground">Phone</h3>
            <p className="mt-1 text-lg font-bold text-foreground">(414) 436-0807</p>
            <p className="mt-1 text-xs text-zinc-500">Milwaukee-based support</p>
          </a>

          {/* Email */}
          <a href="mailto:support@nexgigs.com" className="p-6 rounded-xl border border-line bg-card hover:border-brand-orange/50 transition-colors">
            <Mail className="w-5 h-5 text-accent-ink" />
            <h3 className="mt-3 text-sm font-bold text-foreground">Email</h3>
            <p className="mt-1 text-sm font-bold text-accent-ink">support@nexgigs.com</p>
            <p className="mt-1 text-xs text-zinc-500">General inquiries</p>
          </a>

          {/* Careers */}
          <a href="mailto:careers@nexgigs.com" className="p-6 rounded-xl border border-line bg-card hover:border-brand-orange/50 transition-colors">
            <Mail className="w-5 h-5 text-accent-ink" />
            <h3 className="mt-3 text-sm font-bold text-foreground">Careers</h3>
            <p className="mt-1 text-sm font-bold text-accent-ink">careers@nexgigs.com</p>
            <p className="mt-1 text-xs text-zinc-500">Join the team</p>
          </a>

          {/* In-App Support */}
          <Link href="/support" className="p-6 rounded-xl border border-line bg-card hover:border-brand-orange/50 transition-colors">
            <MessageSquare className="w-5 h-5 text-accent-ink" />
            <h3 className="mt-3 text-sm font-bold text-foreground">In-App Support</h3>
            <p className="mt-1 text-sm text-zinc-300">Submit a ticket</p>
            <p className="mt-1 text-xs text-zinc-500">Sign in required</p>
          </Link>
        </div>

        {/* Response Times */}
        <div className="mt-8 p-6 rounded-xl border border-line bg-card">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent-ink" /> Response Times
          </h3>
          <div className="mt-3 grid sm:grid-cols-2 gap-2 text-sm">
            <div className="flex justify-between text-zinc-400">
              <span>Free users</span>
              <span className="text-foreground">48 hours</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Pro Gigger</span>
              <span className="text-foreground">24 hours</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Elite Gigger</span>
              <span className="text-foreground">12 hours</span>
            </div>
            <div className="flex justify-between text-zinc-400">
              <span>Business tier</span>
              <span className="text-foreground">6 hours</span>
            </div>
          </div>
        </div>

        {/* Security */}
        <div className="mt-8 p-6 rounded-xl border border-brand-orange/20 bg-brand-orange/5">
          <h3 className="text-sm font-bold text-accent-ink flex items-center gap-2">
            <Shield className="w-4 h-4" /> Report a Security Issue
          </h3>
          <p className="mt-2 text-sm text-zinc-300">
            Found a security vulnerability? Please report it responsibly to{" "}
            <a href="mailto:security@nexgigs.com" className="text-accent-ink hover:underline">
              security@nexgigs.com
            </a>
            . We take security seriously and will respond within 24 hours.
          </p>
        </div>

        {/* Back to Home */}
        <div className="mt-10 text-center">
          <Link href="/" className="text-sm text-accent-ink hover:underline">
            ← Back to NexGigs
          </Link>
        </div>
      </div>
    </div>
  );
}
