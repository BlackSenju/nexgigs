"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  X,
  Sparkles,
  Briefcase,
  Hammer,
  ShoppingBag,
  ArrowRight,
} from "lucide-react";
import { markWelcomeSeen } from "@/lib/actions/onboarding";
import { Avatar } from "@/components/ui/avatar";
import { ImageHeaderEditor } from "@/components/profile/image-header-editor";

type WelcomeModalProps = {
  firstName: string;
  lastInitial?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
};

/**
 * Full-screen onboarding modal shown once to new members.
 *
 * First a "make it yours" step for a photo and banner (each saves as soon as
 * it's cropped, so Skip loses nothing already added), then three next steps:
 * build profile with AI, take a tour, or skip. Finishing either way calls
 * `markWelcomeSeen()` so the modal never re-appears for this user.
 */
export function WelcomeModal({ firstName, lastInitial = "", avatarUrl = null, bannerUrl = null }: WelcomeModalProps) {
  const [open, setOpen] = useState(true);
  const [step, setStep] = useState<"look" | "next">("look");
  const [look, setLook] = useState({ avatar: avatarUrl, banner: bannerUrl });
  const [, startTransition] = useTransition();

  if (!open) return null;

  const markSeen = () => {
    startTransition(() => {
      void markWelcomeSeen();
    });
  };

  const handleClose = () => {
    markSeen();
    setOpen(false);
  };

  const handleAiProfile = () => {
    markSeen();
    // Link handles navigation; modal will unmount on route change.
  };

  const handleTour = () => {
    markSeen();
    setOpen(false);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("nexgigs:start-tour"));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-modal-title"
    >
      <div className="relative w-full max-w-md rounded-card bg-gradient-to-br from-card via-card to-background border border-brand-orange/30 shadow-2xl overflow-hidden">
        {/* Decorative gradient glow */}
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-br from-brand-orange/10 via-transparent to-transparent" />

        {/* Close button */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-zinc-800/80 hover:bg-zinc-700 flex items-center justify-center text-zinc-400 hover:text-foreground transition-colors"
          aria-label="Close welcome modal"
        >
          <X className="w-4 h-4" />
        </button>

        {step === "look" ? (
        <div className="relative p-6">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-accent-ink" />
            <span className="text-xs uppercase tracking-wider text-accent-ink font-bold">
              Welcome aboard
            </span>
          </div>
          <h2
            id="welcome-modal-title"
            className="text-2xl font-bold text-foreground leading-tight"
          >
            Make it yours, {firstName}
          </h2>
          <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
            Add a photo and a banner so people know who they&apos;re working with.
            You can change them anytime in Settings.
          </p>

          <ImageHeaderEditor
            className="mt-5"
            bannerKind="banner"
            bannerUrl={look.banner}
            pictureKind="avatar"
            pictureUrl={look.avatar}
            picture={<Avatar src={look.avatar} firstName={firstName} lastInitial={lastInitial} size="xl" />}
            onChange={(kind, url) =>
              setLook((current) => (kind === "avatar" ? { ...current, avatar: url } : { ...current, banner: url }))}
          />

          <div className="mt-6 space-y-2">
            <button
              type="button"
              onClick={() => setStep("next")}
              className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl bg-brand-orange hover:bg-brand-orange/90 text-accent-fg text-sm font-bold transition-colors"
            >
              {look.avatar || look.banner ? "Looks good" : "Next"}
              <ArrowRight className="w-4 h-4" />
            </button>
            {!look.avatar && !look.banner && (
              <button
                type="button"
                onClick={() => setStep("next")}
                className="w-full px-4 py-2 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
              >
                Skip for now
              </button>
            )}
          </div>
        </div>
        ) : (
        <div className="relative p-6">
          {/* Header */}
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-accent-ink" />
            <span className="text-xs uppercase tracking-wider text-accent-ink font-bold">
              Welcome aboard
            </span>
          </div>
          <h2
            id="welcome-modal-title"
            className="text-2xl font-bold text-foreground leading-tight"
          >
            Welcome to NexGigs, {firstName}! <span aria-hidden="true">👋</span>
          </h2>
          <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
            You can earn money, hire local help, sell in the shop, and more —
            all in one place.
          </p>

          {/* Feature highlights */}
          <div className="mt-5 space-y-2">
            <FeatureRow
              icon={<Briefcase className="w-4 h-4 text-accent-ink" />}
              emoji="💼"
              title="Earn from your skills"
              description="Get hired for gigs near you"
            />
            <FeatureRow
              icon={<Hammer className="w-4 h-4 text-accent-ink" />}
              emoji="🔨"
              title="Hire trusted locals"
              description="Post a job and find help fast"
            />
            <FeatureRow
              icon={<ShoppingBag className="w-4 h-4 text-accent-ink" />}
              emoji="🛒"
              title="Buy & sell in the shop"
              description="Products and services in your area"
            />
          </div>

          {/* Business note */}
          <div className="mt-5 p-3 rounded-lg bg-green-500/5 border border-green-500/20">
            <p className="text-xs text-zinc-400 leading-relaxed">
              <span className="text-green-400 font-semibold">
                Representing a business?
              </span>{" "}
              You can set up your company profile anytime from Settings.
            </p>
          </div>

          {/* Actions */}
          <div className="mt-6 space-y-2">
            <Link
              href="/settings/ai-profile"
              onClick={handleAiProfile}
              className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-xl bg-brand-orange hover:bg-brand-orange/90 text-accent-fg text-sm font-bold transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              Build My Profile with AI
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={handleTour}
              className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-line-strong text-foreground text-sm font-semibold transition-colors"
            >
              Take a Tour
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="w-full px-4 py-2 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Skip for now
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}

type FeatureRowProps = {
  icon: React.ReactNode;
  emoji: string;
  title: string;
  description: string;
};

function FeatureRow({ icon, emoji, title, description }: FeatureRowProps) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-zinc-800/40 border border-line">
      <div className="w-9 h-9 rounded-lg bg-brand-orange/10 flex items-center justify-center flex-shrink-0">
        <span className="text-base" aria-hidden="true">
          {emoji}
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          {icon}
          <h3 className="text-sm font-bold text-foreground truncate">{title}</h3>
        </div>
        <p className="text-xs text-zinc-400 truncate">{description}</p>
      </div>
    </div>
  );
}
