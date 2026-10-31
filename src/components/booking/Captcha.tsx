import { useEffect, useRef } from 'react';

const SITE_KEY = import.meta.env['VITE_TURNSTILE_SITE_KEY'] as string | undefined;
/** CAPTCHA is enforced only when the owner has configured Cloudflare Turnstile keys. */
export const captchaRequired = !!SITE_KEY;

declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; remove: (id: string) => void } }
}

export function Captcha({ onToken }: { onToken: (token: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SITE_KEY || !ref.current) return;
    let id: string | undefined;
    const mount = () => { if (ref.current && window.turnstile) id = window.turnstile.render(ref.current, { sitekey: SITE_KEY, callback: onToken, 'expired-callback': () => onToken('') }); };
    if (window.turnstile) mount();
    else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true; script.onload = mount;
      document.head.appendChild(script);
    }
    return () => { if (id && window.turnstile) window.turnstile.remove(id); };
  }, [onToken]);
  return <div ref={ref} />;
}
