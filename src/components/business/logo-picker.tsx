"use client";

import { BusinessLogo } from "@/components/profile/business-logo";
import { useProfileImage } from "@/components/profile/use-profile-image";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

interface LogoPickerProps {
  url: string | null;
  businessName: string;
  onChange: (url: string | null) => void;
}

/** Add, change or remove the company logo. It saves by itself, apart from the form around it. */
export function LogoPicker({ url, businessName, onChange }: LogoPickerProps) {
  const logo = useProfileImage("business_logo", onChange);
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-foreground">Company logo</p>
      <div className="flex items-center gap-4">
        <BusinessLogo url={url} name={businessName.trim() || "Company"} />
        <div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" loading={logo.busy} onClick={logo.choose}>
              {url ? "Change logo" : "Add logo"}
            </Button>
            {url && (
              <Button type="button" variant="ghost" size="sm" disabled={logo.busy} onClick={() => void logo.remove()}>
                Remove
              </Button>
            )}
          </div>
          <p className="mt-2 text-xs text-fg-muted">Shown on your company page. Saved as soon as you add it.</p>
        </div>
      </div>
      {logo.error && <Notice tone="danger" className="mt-3">{logo.error}</Notice>}
      {logo.elements}
    </div>
  );
}
