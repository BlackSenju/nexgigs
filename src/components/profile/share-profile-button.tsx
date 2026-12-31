"use client";

import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { profileShareUrl } from "@/lib/profile-view";

const COPIED_FOR_MS = 2000;

interface ShareProfileButtonProps {
  /** Whose profile the link opens. */
  userId: string;
  /** The member's public name, for the phone's share sheet. */
  name: string;
  /** A new attempt began, so an earlier failure message can go. */
  onStart?: () => void;
  /** Sharing and copying both failed; `url` is the link, so the page can show it. */
  onFailed: (url: string) => void;
  className?: string;
}

/** Opens the phone's share sheet, or copies the public profile link where there is none. */
export function ShareProfileButton({ userId, name, onStart, onFailed, className }: ShareProfileButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function handleShare() {
    const url = profileShareUrl(window.location.origin, userId);
    onStart?.();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `${name} on NexGigs`, url });
        return;
      } catch (error) {
        // Closing the share sheet without choosing anything is not a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("The share sheet failed; copying the link", error);
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch (error) {
      console.error("Copying the profile link failed", error);
      onFailed(url);
    }
  }

  return (
    <>
      <Button variant="outline" onClick={handleShare} className={className}>
        <Share2 aria-hidden="true" className="h-4 w-4" />
        {copied ? "Link copied" : "Share"}
      </Button>
      {/* Outside the button, where screen readers do announce a change. */}
      <span aria-live="polite" className="sr-only">{copied ? "Link copied" : ""}</span>
    </>
  );
}
