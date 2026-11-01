import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/lib/backend/auth-middleware';
import { ALL_SITE_LANGS } from '@/lib/translation-rules';
import { ALL_LANGUAGES } from '@/lib/i18n';

export type TranslateResult = { ok: true; translations: Record<string, string> } | { ok: false; error: 'forbidden' | 'not_configured' | 'rate_limited' | 'credits' | 'failed' };

const langCode = z.string().refine(code => (ALL_SITE_LANGS as string[]).includes(code));
const schema = z.object({
  text: z.string().trim().min(1).max(4000),
  source: langCode,
  targets: z.array(langCode).min(1).max(ALL_SITE_LANGS.length),
});

const GATEWAY = 'https://ai.gateway.lovable.dev/v1/chat/completions';
const MODEL = 'google/gemini-3-flash-preview';
const nameOf = (code: string) => {
  const entry = ALL_LANGUAGES.find(l => l.code === code);
  return `${new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code}${entry ? ` (${entry.label})` : ''}`;
};

async function translateBatch(key: string, text: string, source: string, targets: string[]): Promise<Record<string, string> | TranslateResult> {
  const properties = Object.fromEntries(targets.map(code => [code, { type: 'string', description: `Translation into ${nameOf(code)}` }]));
  const response = await fetch(GATEWAY, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: 'You translate short hotel website texts (room names, descriptions, captions, policies) for Siwa Palace, an eco-lodge in Siwa Oasis, Egypt. Translate faithfully and naturally for guests. Keep the meaning exact: never add, remove or embellish facts, numbers, prices or amenities. Keep proper names (Siwa, Siwa Palace, Shali, Cleopatra) recognisable. Keep line breaks. Return every requested language.' },
        { role: 'user', content: `Source language: ${nameOf(source)}\n\nText:\n${text}` },
      ],
      tools: [{ type: 'function', function: { name: 'save_translations', description: 'Return the translations keyed by language code.', parameters: { type: 'object', properties, required: targets, additionalProperties: false } } }],
      tool_choice: { type: 'function', function: { name: 'save_translations' } },
    }),
  });
  if (response.status === 429) return { ok: false, error: 'rate_limited' };
  if (response.status === 402) return { ok: false, error: 'credits' };
  if (!response.ok) { console.error('Translation gateway error', response.status, (await response.text()).slice(0, 300)); return { ok: false, error: 'failed' }; }
  const body = await response.json() as { choices?: { message?: { tool_calls?: { function?: { arguments?: string } }[] } }[] };
  const args = body.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (!args) return { ok: false, error: 'failed' };
  try { return JSON.parse(args) as Record<string, string>; } catch { return { ok: false, error: 'failed' }; }
}

/** Dashboard-only automatic translation of owner-written text into the website languages. */
export const translateText = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }): Promise<TranslateResult> => {
    const { data: roles } = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (!(roles ?? []).some(r => r.role === 'admin' || r.role === 'staff')) return { ok: false, error: 'forbidden' };
    const key = process.env['LOVABLE_API_KEY'];
    if (!key) return { ok: false, error: 'not_configured' };
    const targets = [...new Set(data.targets)].filter(code => code !== data.source);
    // Two parallel halves keep each answer short and fast.
    const half = Math.ceil(targets.length / 2);
    const batches = [targets.slice(0, half), targets.slice(half)].filter(b => b.length);
    try {
      const results = await Promise.all(batches.map(batch => translateBatch(key, data.text, data.source, batch)));
      const failure = results.find((r): r is Extract<TranslateResult, { ok: false }> => 'ok' in r && r.ok === false);
      if (failure) return failure;
      const translations: Record<string, string> = {};
      for (const r of results as Record<string, unknown>[]) for (const code of targets) if (typeof r[code] === 'string' && (r[code] as string).trim()) translations[code] = (r[code] as string).trim();
      return { ok: true, translations };
    } catch (e) {
      console.error('Translation failed', e instanceof Error ? e.message : e);
      return { ok: false, error: 'failed' };
    }
  });
