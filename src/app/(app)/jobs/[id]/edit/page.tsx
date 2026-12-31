import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackButton } from "@/components/ui/back-button";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-header";
import { getGigForEdit } from "@/lib/actions/gig-edit";
import { signInPath } from "@/lib/route-access";
import { NOT_LISTED } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { EditGigForm } from "./edit-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit gig | NexGigs", robots: NOT_LISTED };

export default async function EditGigPage({ params }: { params: { id: string } }) {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) redirect(signInPath(`/jobs/${params.id}/edit`));

  // Only the member's own gigs come back as anything but "missing".
  const gig = await getGigForEdit(params.id);
  if (gig.state === "missing") notFound();

  return (
    <PageContainer width="narrow">
      <BackButton fallbackHref={`/jobs/${params.id}`} />
      <header className="mb-8 mt-4">
        <h1 className="page-title">Edit gig</h1>
      </header>
      {gig.state === "ready" ? (
        <EditGigForm gigId={params.id} gig={gig.edit} hasApplicants={gig.hasApplicants} />
      ) : gig.state === "failed" ? (
        <Notice tone="danger" title="We couldn't load this gig">Refresh the page to try again.</Notice>
      ) : (
        <Notice
          title={gig.state === "hiring" ? "You're hiring someone for this gig" : "This gig isn't open any more"}
          action={<ButtonLink href={`/jobs/${params.id}`} variant="outline" size="sm">View gig</ButtonLink>}
        >
          {gig.state === "hiring"
            ? "The details stay as agreed while a hire is under way. To change them, cancel the hire first."
            : "Only open gigs can be edited."}
        </Notice>
      )}
    </PageContainer>
  );
}
