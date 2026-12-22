import { redirect } from "next/navigation";
import { BackButton } from "@/components/ui/back-button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { TESTIMONIAL_PATH, toMyTestimonial } from "@/lib/testimonials";
import { TestimonialForm } from "./testimonial-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your testimonial" };

/** Share, change or remove what you say about NexGigs. */
export default async function TestimonialPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?redirect=${TESTIMONIAL_PATH}`);

  const [{ data, error }, { data: profile }] = await Promise.all([
    supabase.rpc("nexgigs_my_testimonial"),
    supabase.from("nexgigs_profiles").select("first_name, last_initial, avatar_url").eq("id", user.id).maybeSingle(),
  ]);
  if (error) console.error("[testimonials.mine]", error.code);
  const mine = error ? null : toMyTestimonial(data);

  return (
    <div className="mx-auto max-w-2xl px-4 py-4">
      <BackButton fallbackHref="/settings" />
      <PageHeader
        title="Your testimonial"
        description="Tell people how NexGigs is working for you. We read each one before it can show on the home and Business pages."
      />
      {!mine || !profile ? (
        <Notice tone="danger">We couldn&apos;t load this just now. Refresh to try again.</Notice>
      ) : mine.isAdmin ? (
        <Notice>NexGigs admins can&apos;t post testimonials.</Notice>
      ) : (
        <TestimonialForm
          mine={mine}
          firstName={profile.first_name}
          lastInitial={profile.last_initial || null}
          avatarUrl={profile.avatar_url}
        />
      )}
    </div>
  );
}
