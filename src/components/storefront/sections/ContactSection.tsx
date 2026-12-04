import { Globe, Phone, Mail, Camera, Music2, Users, Video } from "lucide-react";
import type { SocialLinks } from "@/lib/actions/storefronts";

// lucide-react 1.x removed branded social icons (trademark concerns), so we
// use platform-agnostic alternatives. The label text below ("Instagram",
// "Facebook", etc.) carries the platform identity; the icon is decorative.
const Instagram = Camera;
const Facebook = Users;
const Youtube = Video;

export interface ContactSectionProps {
  social: SocialLinks | null;
  businessName: string;
}

export function ContactSection({ social, businessName }: ContactSectionProps) {
  if (!social) return null;
  const items = buildItems(social);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="store-contact-heading">
      <h2 id="store-contact-heading" className="section-title">Get in touch</h2>
      <p className="mt-1 text-sm leading-6 text-fg-muted">
        Reach {businessName} directly.
      </p>

      <ul className="mt-4 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.label}>
            <a
              href={item.href}
              target={item.external ? "_blank" : undefined}
              rel={item.external ? "noopener noreferrer" : undefined}
              className="flex items-center gap-3 rounded-card border border-line bg-card px-4 py-3 shadow-card transition-colors hover:border-line-strong"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color:var(--sf-brand)] text-[color:var(--sf-on-brand)]">
                <item.Icon aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="eyebrow block">{item.label}</span>
                <span className="block truncate text-sm text-foreground">{item.display}</span>
                {item.external && <span className="sr-only">(opens in a new tab)</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ContactItem {
  label: string;
  display: string;
  href: string;
  external: boolean;
  Icon: typeof Globe;
}

function buildItems(social: SocialLinks): ContactItem[] {
  const out: ContactItem[] = [];
  if (social.phone) {
    out.push({
      label: "Call",
      display: social.phone,
      href: `tel:${social.phone.replace(/[^+\d]/g, "")}`,
      external: false,
      Icon: Phone,
    });
  }
  if (social.email) {
    out.push({
      label: "Email",
      display: social.email,
      href: `mailto:${social.email}`,
      external: false,
      Icon: Mail,
    });
  }
  if (social.website) {
    out.push({
      label: "Website",
      display: trimUrl(social.website),
      href: social.website,
      external: true,
      Icon: Globe,
    });
  }
  if (social.instagram) {
    out.push({
      label: "Instagram",
      display: trimUrl(social.instagram),
      href: social.instagram,
      external: true,
      Icon: Instagram,
    });
  }
  if (social.tiktok) {
    out.push({
      label: "TikTok",
      display: trimUrl(social.tiktok),
      href: social.tiktok,
      external: true,
      Icon: Music2,
    });
  }
  if (social.facebook) {
    out.push({
      label: "Facebook",
      display: trimUrl(social.facebook),
      href: social.facebook,
      external: true,
      Icon: Facebook,
    });
  }
  if (social.youtube) {
    out.push({
      label: "YouTube",
      display: trimUrl(social.youtube),
      href: social.youtube,
      external: true,
      Icon: Youtube,
    });
  }
  return out;
}

function trimUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}
