import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechError } from '@profullstack/live-translate';

import { C0mputeTranslator } from './c0mpute';

const answer = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
const replies = (...all: Response[]) => {
  const fetcher = vi.fn<typeof fetch>();
  all.forEach((one) => fetcher.mockResolvedValueOnce(one));
  return fetcher;
};

describe('C0mputeTranslator', () => {
  beforeEach(() => {
    vi.stubEnv('C0MPUTE_FAST_MODELS', 'one,two');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns one translation per phrase, in order', async () => {
    const fetcher = replies(answer('Sure:\n```json\n["hola", "mundo"]\n```'));
    const out = await new C0mputeTranslator('k', fetcher).translate(['hello', 'world'], 'en', 'es');
    expect(out.texts).toEqual(['hola', 'mundo']);
    expect(fetcher.mock.calls[0]![0]).toBe('https://infernetprotocol.com/v1/chat/completions');
  });

  it('asks the next model when a phrase was dropped', async () => {
    const fetcher = replies(answer('["hola"]'), answer('["hola", "mundo"]'));
    const out = await new C0mputeTranslator('k', fetcher).translate(['hello', 'world'], 'en', 'es');
    expect(out.texts).toEqual(['hola', 'mundo']);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('maps rate limits to 429 once every model refused', async () => {
    const fetcher = replies(answer('', 429), answer('', 429));
    const error = await new C0mputeTranslator('k', fetcher).translate(['hi'], 'en', 'es').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SpeechError);
    expect((error as SpeechError).status).toBe(429);
  });

  it('is unavailable without a key', async () => {
    const translator = new C0mputeTranslator('', replies());
    expect(translator.available()).toBe(false);
    await expect(translator.translate(['hi'], 'en', 'es')).rejects.toMatchObject({ status: 503 });
  });
});
