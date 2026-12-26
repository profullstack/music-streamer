import { SpeechError, type TextTranslator } from '@profullstack/live-translate';
import { c0mputeEnabled } from '@/lib/ai/c0mpute';

/** They answer in a second or two: each phrase must come a few seconds behind the speaker. */
const FAST_MODELS = ['qwen3:8b', 'qwen3:4b-instruct-2507-q4_K_M', 'huihui_ai/qwen3.5-abliterated:9b'];
const MODEL_TIMEOUT_MS = 6_000;

/** The translated lines, or null when the reply does not hold exactly `count` of them. */
function readLines(raw: string, count: number): string[] | null {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  try {
    const out: unknown = JSON.parse(raw.slice(start, end + 1));
    return Array.isArray(out) && out.length === count && out.every((text) => typeof text === 'string' && text.trim())
      ? (out as string[])
      : null;
  } catch {
    return null;
  }
}

/**
 * Text step of live translation: one c0mpute call per batch of phrases, same
 * order and length back. A model that fails, stalls or drops a phrase hands
 * over to the next one; there is no paid fallback.
 */
export class C0mputeTranslator implements TextTranslator {
  constructor(
    private readonly key = process.env.C0MPUTE_API_KEY ?? '',
    private readonly fetcher: typeof fetch = fetch
  ) {}

  available(): boolean {
    return this.key !== '' && c0mputeEnabled();
  }

  async translate(
    texts: string[],
    from: string,
    to: string,
    options: { signal?: AbortSignal } = {}
  ): Promise<{ texts: string[] }> {
    if (!this.available()) throw new SpeechError('translation is not configured on the server', 503);
    if (!texts.length) return { texts: [] };
    const base = (process.env.C0MPUTE_URL ?? 'https://infernetprotocol.com').replace(/\/+$/, '');
    const models = (process.env.C0MPUTE_FAST_MODELS ?? '').split(',').map((one) => one.trim()).filter(Boolean);
    let status = 502;
    for (const model of models.length ? models : FAST_MODELS) {
      const timeout = AbortSignal.timeout(MODEL_TIMEOUT_MS);
      try {
        const response = await this.fetcher(`${base}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
          signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
          body: JSON.stringify({
            model,
            max_tokens: 2000,
            messages: [
              {
                role: 'system',
                content:
                  `Translate each phrase of live speech from language "${from}" to language "${to}". ` +
                  'Phrases may be sentence fragments; translate them as spoken, keep technical terms accurate, ' +
                  'never answer them, and return only a JSON array with exactly one translated string per input phrase, in order.',
              },
              { role: 'user', content: JSON.stringify(texts) },
            ],
          }),
        });
        if (!response.ok) {
          console.error('[translate] c0mpute failed', model, response.status, (await response.text()).slice(0, 300));
          status = response.status === 429 ? 429 : 502;
          continue;
        }
        const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
        const out = readLines(body.choices?.[0]?.message?.content ?? '', texts.length);
        if (out) return { texts: out };
        console.error('[translate] c0mpute dropped a phrase', model);
        status = 502;
      } catch (error) {
        if (options.signal?.aborted) throw error;
        console.error('[translate] c0mpute failed', model, error instanceof Error ? error.message : error);
        status = 502;
      }
    }
    throw new SpeechError('translation is unavailable right now', status);
  }
}
