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

const MODEL = 'openai/gpt-6-astra';
const nameOf = (code: string) => {
  const entry = ALL_LANGUAGES.find(l => l.code === code);
  return `${new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code}${entry ? ` (${entry.label})` : ''}`;
};
const INSTRUCTIONS = 'You translate short hotel website texts (room names, descriptions, captions, policies) for Siwa Palace, an eco-lodge in Siwa Oasis, Egypt. Translate faithfully and naturally for guests. Keep the meaning exact: never add, remove or embellish facts, numbers, prices or amenities. Keep proper names (Siwa, Siwa Palace, Shali, Cleopatra) recognisable. Keep line breaks. Fill every requested language code with its translation.';

type Failure = Extract<TranslateResult, { ok: false }>;
async function translateBatch(key: string, text: string, source: string, targets: string[]): Promise<Record<string, string> | Failure> {
  const { createOpenAI } = await import('@ai-sdk/openai');
  const { streamText, Output, jsonSchema, NoObjectGeneratedError, APICallError } = await import('ai');
  const provider = createOpenAI({ baseURL: 'https://ai.gateway.lovable.dev/v1', apiKey: key, headers: { 'Lovable-API-Key': key, 'X-Lovable-AIG-SDK': 'vercel-ai-sdk' } });
  const schema = jsonSchema<Record<string, string>>({
    type: 'object',
    properties: Object.fromEntries(targets.map(code => [code, { type: 'string', description: `Translation into ${nameOf(code)}` }])),
    required: targets, additionalProperties: false,
  });
  try {
    const result = streamText({
      model: provider.responses(MODEL),
      instructions: INSTRUCTIONS,
      messages: [{ role: 'user', content: `Source language: ${nameOf(source)}\nTarget language codes: ${targets.join(', ')}\n\nText:\n${text}` }],
      output: Output.object({ schema }),
      providerOptions: { openai: { forceReasoning: true, reasoningEffort: 'low', reasoningSummary: 'auto', store: false, include: ['reasoning.encrypted_content'] } },
    });
    return await result.output;
  } catch (e) {
    if (APICallError.isInstance(e)) {
      if (e.statusCode === 429) return { ok: false, error: 'rate_limited' };
      if (e.statusCode === 402) return { ok: false, error: 'credits' };
    }
    if (NoObjectGeneratedError.isInstance(e)) console.error('Translation returned no usable text');
    else console.error('Translation gateway error', e instanceof Error ? e.message : e);
    return { ok: false, error: 'failed' };
  }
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
      const failure = results.find((r): r is Failure => 'ok' in r && (r as Failure).ok === false);
      if (failure) return failure;
      const translations: Record<string, string> = {};
      for (const r of results as Record<string, unknown>[]) for (const code of targets) if (typeof r[code] === 'string' && (r[code] as string).trim()) translations[code] = (r[code] as string).trim();
      return { ok: true, translations };
    } catch (e) {
      console.error('Translation failed', e instanceof Error ? e.message : e);
      return { ok: false, error: 'failed' };
    }
  });
