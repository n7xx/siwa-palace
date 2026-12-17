import { PropertyFactsBar } from "@/components/BookingProperty";
import { brandImageMetadata, breadcrumbJsonLd, canonicalMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro, SOCIAL } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { DEST } from "@/lib/editorial-media";
import { ContactForm } from "@/components/ContactForm";
import { Button } from "@/components/ui/button";
import { MapPin, Globe, ArrowUpRight, Mail, Instagram, Facebook, Phone } from "lucide-react";
import { useStore } from "@/lib/store-context";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { useListingCopy, listingRecord } from "@/lib/booking-listing-copy";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/contact").meta,
      { title: "Contact — Siwa Palace, Siwa Oasis" },
      {
        name: "description",
        content:
          "Reach Siwa Palace Ecolodges Houses in Siwa Oasis through its official pages or prepare a stay request.",
      },
      { property: "og:title", content: "Contact Siwa Palace" },
      { property: "og:description", content: "Get in touch with Siwa Palace Ecolodges Houses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: canonicalMetadata("/contact").links,
    scripts: [breadcrumbJsonLd("/contact", "Contact")],
  }),
  component: ContactPage,
});

function ContactPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const ct = useStore().data.settings.contact;
  const hasDirect = !!(ct.phone || ct.email);
  return (
    <PageShell overlay>
      <PageIntro
        title={c("contact.title")}
        lead={c("contact.lead")}
        image={{ src: DEST.palms.src, srcSet: DEST.palms.srcSet, alt: c("img.palms") }}
      />
      <PropertyFactsBar />
      <p className="bg-secondary px-5 py-3 text-center text-xs text-muted-foreground">
        {c("gal.illustrative")}
      </p>
      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-16 lg:grid-cols-12 lg:gap-16 lg:px-8 lg:py-20">
        <aside className="min-w-0 space-y-8 lg:col-span-4">
          <div>
            <MapPin className="text-copper" aria-hidden />
            <h2 className="mt-4 font-display text-3xl">{c("contact.location")}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              {l("name")}
              <br />
              {ct.address === listingRecord("address").en
                ? l("address")
                : ct.address || c("contact.locationBody")}
            </p>
            <p className="mt-3 text-sm text-muted-foreground">{l("distance")}</p>
            {ct.mapUrl && (
              <Button asChild variant="link" className="mt-3 px-0">
                <a href={ct.mapUrl} target="_blank" rel="noreferrer">
                  {c("contact.map")} <ArrowUpRight aria-hidden />
                </a>
              </Button>
            )}
          </div>
          <div className="border-t border-border pt-7">
            <Globe className="text-copper" aria-hidden />
            <h2 className="mt-4 font-display text-3xl">{c("contact.official")}</h2>
            <ul className="mt-4 divide-y divide-border">
              {SOCIAL.map((s, i) => (
                <li key={s.label}>
                  <Button
                    asChild
                    variant="ghost"
                    className="h-14 w-full justify-between rounded-none px-0"
                  >
                    <a href={s.href} target="_blank" rel="noreferrer">
                      <span className="flex items-center gap-3">
                        {i === 0 ? <Instagram aria-hidden /> : <Facebook aria-hidden />}
                        {ui(s.label)}
                      </span>
                      <ArrowUpRight aria-hidden />
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
          {hasDirect && (
            <div className="border-t border-border pt-7">
              <Mail className="text-copper" aria-hidden />
              <h2 className="mt-4 font-display text-3xl">{c("contact.direct")}</h2>
              <div className="mt-3 space-y-3 break-words">
                {ct.phone && (
                  <a className="flex min-h-11 items-center gap-3 text-sm" href={`tel:${ct.phone}`}>
                    <Phone className="size-4 shrink-0 text-primary" aria-hidden />
                    <bdi>{ct.phone}</bdi>
                  </a>
                )}
                {ct.email && (
                  <a
                    className="flex min-h-11 items-center gap-3 text-sm"
                    href={`mailto:${ct.email}`}
                  >
                    <Mail className="size-4 shrink-0 text-primary" aria-hidden />
                    <bdi>{ct.email}</bdi>
                  </a>
                )}
              </div>
            </div>
          )}
          <div className="border-t border-border pt-7">
            <Button
              asChild
              variant="hospitality"
              className="h-auto min-h-12 w-full justify-between whitespace-normal px-5 py-3"
            >
              <Link to="/book">
                {c("nav.enquire")} <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
              </Link>
            </Button>
          </div>
        </aside>
        <div className="contact-page-form min-w-0 lg:col-span-8">
          <ContactForm />
        </div>
      </section>
    </PageShell>
  );
}
