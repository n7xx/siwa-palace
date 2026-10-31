import google from '@/assets/google-signin-logo.png.asset.json';
import appleLight from '@/assets/apple-signin-logo-light.png.asset.json';
import appleDark from '@/assets/apple-signin-logo-dark.png.asset.json';

export function SocialProviderLogo({ provider }: { provider: 'google' | 'apple' }) {
  return <span className="inline-grid size-5 shrink-0 place-items-center" aria-hidden>
    {provider === 'google' ? <img src={google.url} alt="" className="size-5 object-contain" /> : <>
      <img src={appleLight.url} alt="" className="h-5 w-4 object-contain dark:hidden" />
      <img src={appleDark.url} alt="" className="hidden h-5 w-4 object-contain dark:block" />
    </>}
  </span>;
}