import { describe, expect, it } from 'vitest';
import { readGoogleAnswer, translateWithGoogle } from '@/lib/google-translate';
import { reconnectDelayMs } from '@/lib/backend/realtime';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('dashboard translation uses ordinary Google Translate', () => {
  it('reads both answer shapes', () => {
    expect(readGoogleAnswer(['Chambre'])).toBe('Chambre');
    expect(readGoogleAnswer([['Chambre', 'en']])).toBe('Chambre');
    expect(readGoogleAnswer({})).toBe('');
  });
  it('asks Google once per language and keeps every answer', async () => {
    const asked: string[] = [];
    const fake = (async (url: string) => {
      const tl = new URL(url).searchParams.get('tl')!;
      asked.push(tl);
      return reply(200, [`text-${tl}`]);
    }) as typeof fetch;
    const r = await translateWithGoogle('غرفة', 'ar', ['fr', 'ja', 'fi'], fake);
    expect(asked.sort()).toEqual(['fi', 'fr', 'ja']);
    expect(r.translations).toEqual({ fr: 'text-fr', ja: 'text-ja', fi: 'text-fi' });
    expect(r.failed).toEqual([]);
  });
  it('a busy Google leaves the remaining languages empty instead of guessing', async () => {
    const fake = (async () => reply(429, null)) as typeof fetch;
    const r = await translateWithGoogle('غرفة', 'ar', ['fr', 'ja'], fake);
    expect(r.rateLimited).toBe(true);
    expect(r.translations).toEqual({});
    expect(r.failed.sort()).toEqual(['fr', 'ja']);
  });
});

describe('live dashboard reconnects by itself', () => {
  it('retries after 2s, then waits longer, never more than 30s', () => {
    expect(reconnectDelayMs(0)).toBe(2000);
    expect(reconnectDelayMs(1)).toBe(4000);
    expect(reconnectDelayMs(10)).toBe(30000);
  });
});
