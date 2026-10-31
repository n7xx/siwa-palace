import socialImage from '@/assets/siwa-palace-social.jpg.asset.json';

// Fallback host for the image's owning project; set VITE_SITE_URL for the real public domain.
const assetOrigin = `https://id-preview--${socialImage.project_id}.lovable.app`;

/** Configure the public host before building externally; never derive crawler tags from browser state. */
export function socialImageUrl(siteUrl = import.meta.env['VITE_SITE_URL']): string {
  if (siteUrl) {
    try {
      const origin = new URL(siteUrl);
      if (origin.protocol === 'https:') return new URL(socialImage.url, origin.origin).href;
    } catch { /* An invalid origin must not produce broken image tags. */ }
  }
  return new URL(socialImage.url, assetOrigin).href;
}

export function brandImageMetadata() {
  const url = socialImageUrl();
  return [
    { property: 'og:image', content: url },
    { property: 'og:image:secure_url', content: url },
    { property: 'og:image:type', content: 'image/jpeg' },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { property: 'og:image:alt', content: 'Siwa Palace logo' },
    { name: 'twitter:image', content: url },
    { name: 'twitter:image:alt', content: 'Siwa Palace logo' },
  ];
}