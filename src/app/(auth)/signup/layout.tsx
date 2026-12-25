import { pageMetadata } from "@/lib/seo";

export const metadata = {
  ...pageMetadata({
    title: "Sign up free | NexGigs",
    description: "Create a free NexGigs account to find local gigs, hire help, or sell what you make in Milwaukee.",
    path: "/signup",
  }),
  // The other sign-in pages aren't listed (see ../layout.tsx).
  robots: { index: true, follow: true },
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
