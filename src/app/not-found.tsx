import { Compass } from "lucide-react";
import { BrandLink } from "@/components/layout/brand-link";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-page items-center px-4 sm:px-8">
          <BrandLink />
        </div>
      </header>
      <main>
        <EmptyState
          icon={Compass}
          headingLevel="h2"
          title="We can't find that page"
          description="The link may be old, or the listing may have been taken down."
          action={(
            <>
              <ButtonLink href="/">Go to home</ButtonLink>
              <ButtonLink href="/shop" variant="outline">Browse the shop</ButtonLink>
            </>
          )}
          className="py-24"
        />
      </main>
    </div>
  );
}
