import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell, PageIntro, SOCIAL } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";
import { ContactForm } from "@/components/ContactForm";
import { SupportChatEntry } from "@/components/SupportChatEntry";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  Globe,
  ArrowUpRight,
  Mail,
  Instagram,
  Facebook,
  Phone,
  MessageCircle,
} from "lucide-react";
import { useStore } from "@/lib/store-context";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { ownerAddressOrNull } from "@/lib/photo-credit";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  resolveMedia,
  resolveMediaItems,
  MEDIA_SLOTS,
} from "@/lib/media";
import { photoCaptionText } from "@/lib/booking-listing-copy";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/contact")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/contact", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "تواصل مع سيوة بالاس | فندق في واحة سيوة، مصر"
            : "Contact Siwa Palace | Hotel in Siwa Oasis, Egypt",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "تواصل مع سيوه بالاس في واحة سيوة: التليفون وواتساب الرسمي +20 10 15899245، شارع الشحايم، لمساعدة الحجز المباشر."
            : "Contact Siwa Palace Lodge in Siwa Oasis: official phone and WhatsApp +20 10 15899245, El-Shahayem Street, for direct booking help.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar" ? "تواصل مع سيوة بالاس" : "Contact Siwa Palace",
        headLang(ctx?.match ?? {}) === "ar"
          ? "تواصل مع سيوه بالاس في واحة سيوة: +20 10 15899245."
          : "Contact Siwa Palace Lodge in Siwa Oasis: +20 10 15899245.",
      ),
    ],
    links: canonicalMetadata("/contact", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/contact", headLang(ctx?.match ?? {}) === "ar" ? "تواصل" : "Contact"),
    ],
  }),
  component: ContactPage,
});

function ContactPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const { data } = useStore();
  const { lang } = useI18n();
  const ct = data.settings.contact;
  const curated = resolveMediaItems(data, MEDIA_SLOTS.homeImpressions);
  const photograph = curated[3] ?? curated[2] ?? curated[0] ?? resolveMedia(data, MEDIA_SLOTS.hero);
  const hasDirect = !!(ct.phone || ct.email);
  return (
    <PageShell overlay>
      <PageIntro
        title={c("contact.title")}
        lead={c("contact.lead")}
        hero
        image={
          photograph
            ? {
                src: galleryDisplayUrl(photograph),
                srcSet: gallerySrcSet(photograph),
                alt: photoCaptionText(photograph.caption, lang, c("contact.title")),
              }
            : undefined
        }
      />
      <SupportChatEntry variant="contact" />
      <section className="mx-auto grid max-w-7xl gap-12 px-5 py-16 lg:grid-cols-12 lg:gap-16 lg:px-8 lg:py-16">
        <aside className="min-w-0 space-y-8 lg:col-span-4">
          <div>
            <MapPin className="text-copper" aria-hidden />
            <h2 className="mt-4 font-display text-3xl">{c("contact.location")}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Siwa Palace
              <br />
              {ownerAddressOrNull(ct.address) ??
                (lang === "ar"
                  ? "شارع الشحايم، واحة سيوة، مطروح 51714"
                  : "El-Shahayem Street, Siwa Oasis, Matrouh 51714")}
            </p>
            <Button asChild variant="link" className="mt-3 min-h-11 px-0">
              <a
                href={
                  ct.mapUrl && !ct.mapUrl.includes("29.181864308132,25.502430156557")
                    ? ct.mapUrl
                    : "https://www.google.com/maps/search/?api=1&query=Siwa+Palace+Eco-Lodge&query_place_id=ChIJT5-LFFOvehQRFcbLvtw2lMY"
                }
                target="_blank"
                rel="noreferrer"
              >
                {c("contact.map")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </a>
            </Button>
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
                      <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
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
                {ct.phone && (
                  <a
                    className="flex min-h-11 items-center gap-3 text-sm"
                    href={`https://wa.me/${ct.phone.replace(/[^0-9]/g, "")}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden />
                    <span>WhatsApp</span>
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
