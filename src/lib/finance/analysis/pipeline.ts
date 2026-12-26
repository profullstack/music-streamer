/**
 * Finance — report generation pipeline (PRD §3.3).
 *
 * Pure-ish orchestration: build the versioned prompt → call the LLM → parse to
 * typed sections → render markdown → compute cost. The LLM is behind a narrow
 * injectable interface so this is unit-testable without the network.
 */

import type { AiRouter } from '@profullstack/ai-providers';
import { c0mputeJson } from '@/lib/ai/c0mpute';
import { estimateCostUsd } from './cost';
import { isReportUsable, parseReportJson, sectionsToMarkdown } from './parser';
import { MAX_COMPLETION_TOKENS, PROMPT_VERSION, SYSTEM_PROMPT, buildUserPrompt } from './prompt';
import type { FinanceReport, ReportInputs } from './types';

export interface LLMCompletion {
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** finish_reason — 'length' means the budget was exhausted (truncated). */
  finishReason?: string;
  /** Set when the token price does not apply: c0mpute is not billed per token here. */
  costUsd?: number;
}

export interface ReportLLM {
  complete(opts: { system: string; user: string; model: string; maxTokens: number }): Promise<LLMCompletion>;
}

/** What a report is labelled and cached under. c0mpute picks the model itself. */
export function getReportModel(): string {
  return 'c0mpute';
}

export function getFreshnessHours(): number {
  const raw = process.env.FINANCE_REPORT_FRESHNESS_HOURS;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 24;
}

/** Writes on c0mpute only. */
export function createReportLLM(ai?: AiRouter): ReportLLM {
  return {
    async complete(opts) {
      const answer = await c0mputeJson(
        { system: opts.system, user: opts.user, maxTokens: opts.maxTokens, feature: 'finance.report' },
        ai,
      );
      if (!answer) throw new Error('AI service unavailable');
      return {
        content: answer.text,
        promptTokens: answer.inputTokens,
        completionTokens: answer.outputTokens,
        totalTokens: answer.inputTokens + answer.outputTokens,
        costUsd: 0,
      };
    },
  };
}

export class ReportGenerationError extends Error {}

export interface GenerateReportOptions {
  inputs: ReportInputs;
  llm: ReportLLM;
  model?: string;
  now?: Date;
}

/** Generate a structured report for a ticker. Throws if the LLM output is unusable. */
export async function generateReport({
  inputs,
  llm,
  model = getReportModel(),
  now = new Date(),
}: GenerateReportOptions): Promise<FinanceReport> {
  const completion = await llm.complete({
    system: SYSTEM_PROMPT,
    user: buildUserPrompt(inputs),
    model,
    maxTokens: MAX_COMPLETION_TOKENS,
  });

  const { sections, sources: parsedSources } = parseReportJson(completion.content);
  if (!isReportUsable(sections)) {
    // 'length' means the model hit max_completion_tokens before finishing the
    // JSON (often reasoning tokens eating the budget) — distinguish it so the
    // failure is diagnosable rather than a vague "empty report".
    if (completion.finishReason === 'length') {
      throw new ReportGenerationError(
        `Report truncated at the token budget (${MAX_COMPLETION_TOKENS}); raise MAX_COMPLETION_TOKENS`,
      );
    }
    throw new ReportGenerationError('Model returned an empty or unusable report');
  }

  // Merge model-cited sources with the headlines we fed in (dedup by title).
  const sources = [...parsedSources];
  for (const headline of inputs.headlines ?? []) {
    if (!sources.some((s) => s.title === headline.title)) sources.push(headline);
  }

  const markdown = sectionsToMarkdown(inputs.symbol, sections, sources);
  const expiresAt = new Date(now.getTime() + getFreshnessHours() * 60 * 60 * 1000);

  return {
    symbol: inputs.symbol,
    model,
    promptVersion: PROMPT_VERSION,
    sections,
    markdown,
    sources,
    usage: {
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      totalTokens: completion.totalTokens,
      costUsd: completion.costUsd ?? estimateCostUsd(completion.promptTokens, completion.completionTokens),
    },
    generatedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}
