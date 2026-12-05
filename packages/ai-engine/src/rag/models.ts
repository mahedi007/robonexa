/**
 * Workers AI model routing, request shapes and cost accounting.
 *
 * Sources (checked 6 Dec 2026, developers.cloudflare.com/workers-ai/models/…):
 *  - @cf/ibm-granite/granite-4.0-h-micro: input `messages`, `max_tokens`; sync output `{ response, usage, tool_calls }`;
 *    $0.017 / M input tokens, $0.112 / M output tokens. Supported languages are not listed.
 *  - @cf/zai-org/glm-4.7-flash: OpenAI chat-completions output (`choices`, `usage`); `max_completion_tokens`
 *    (`max_tokens` deprecated); `chat_template_kwargs`; "100+ languages"; $0.0605 / M in, $0.40 / M out.
 *    GLM-4.7 thinks by default; `chat_template_kwargs: { enable_thinking: false }` turns it off.
 *  - @cf/google/embeddinggemma-2: 154 neurons / M tokens (embedding eval, 28 Nov 2026).
 * Workers AI price: $0.011 per 1,000 neurons → neurons per 1k tokens = ($ per M tokens) / 0.011.
 */
import type { DetectedLanguage } from '@robonexa/shared';

export const MODELS = {
  granite: '@cf/ibm-granite/granite-4.0-h-micro',
  glm: '@cf/zai-org/glm-4.7-flash',
  embedding: '@cf/google/embeddinggemma-2',
} as const;

export const EMBEDDING_DIMS = 512;
/** EmbeddingGemma prompt format (Google model card); the eval scored it slightly above no prompt. */
export const EMBED_QUERY_PREFIX = 'task: search result | query: ';
export const embedDocPrefix = (title: string) => `title: ${title.trim() || 'none'} | text: `;

interface Pricing { inPer1k: number; outPer1k: number }
const PER_1K = (dollarsPerMillion: number) => dollarsPerMillion / 0.011;
export const PRICING: Record<string, Pricing> = {
  [MODELS.granite]: { inPer1k: PER_1K(0.017), outPer1k: PER_1K(0.112) },
  [MODELS.glm]: { inPer1k: PER_1K(0.0605), outPer1k: PER_1K(0.4) },
  [MODELS.embedding]: { inPer1k: 0.154, outPer1k: 0 },
};
const UNKNOWN_PRICING: Pricing = { inPer1k: PER_1K(0.5), outPer1k: PER_1K(1) }; // conservative for unlisted models

export function neuronsFor(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICING[model] ?? UNKNOWN_PRICING;
  return Math.round(((inputTokens / 1000) * p.inPer1k + (outputTokens / 1000) * p.outPer1k) * 1000) / 1000;
}

export interface AiSettings {
  routing?: Partial<Record<DetectedLanguage, string>>;
  models?: { economy?: string; balanced?: string; embedding?: string };
  max_output_tokens?: number;
}

const DEFAULT_ROUTING: Record<string, string> = { en: MODELS.granite, bn: MODELS.glm, 'bn-Latn': MODELS.glm, mixed: MODELS.glm };

/** Picks the chat model for a reply language. 'balanced'/'tools' bots always use the stronger model. */
export function pickChatModel(settings: AiSettings | undefined, replyLang: DetectedLanguage, profile: string): string {
  if (profile === 'balanced' || profile === 'tools') return settings?.models?.balanced ?? MODELS.glm;
  return settings?.routing?.[replyLang] ?? DEFAULT_ROUTING[replyLang] ?? settings?.models?.economy ?? MODELS.granite;
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

/** Builds the model-specific request body. */
export function chatRequest(model: string, messages: ChatMessage[], maxTokens: number): Record<string, unknown> {
  if (model.startsWith('@cf/zai-org/glm')) {
    return { messages, max_completion_tokens: maxTokens, temperature: 0.3, chat_template_kwargs: { enable_thinking: false } };
  }
  return { messages, max_tokens: maxTokens, temperature: 0.3 };
}

export interface ChatOutput { text: string; promptTokens: number | null; completionTokens: number | null }

/** Reads both output shapes (`response` or OpenAI `choices`) and drops any reasoning text. */
export function parseChatOutput(raw: unknown): ChatOutput {
  const r = (raw ?? {}) as {
    response?: unknown;
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number };
  };
  let text = typeof r.response === 'string' ? r.response
    : typeof r.choices?.[0]?.message?.content === 'string' ? (r.choices[0]!.message!.content as string) : '';
  text = stripReasoning(text);
  const u = r.usage ?? {};
  return {
    text,
    promptTokens: u.prompt_tokens ?? u.input_tokens ?? null,
    completionTokens: u.completion_tokens ?? u.output_tokens ?? null,
  };
}

export function stripReasoning(text: string): string {
  let t = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const close = t.lastIndexOf('</think>');
  if (close >= 0) t = t.slice(close + '</think>'.length);
  if (/<think>/i.test(t)) t = t.slice(0, t.search(/<think>/i)); // unterminated reasoning: keep what came before
  return t.trim();
}

/** Upper-bound estimate used to reserve budget before calling the model. */
export function estimateTurnNeurons(model: string, promptTokens: number, maxOutputTokens: number): number {
  return Math.ceil(neuronsFor(model, promptTokens, maxOutputTokens) * 1.2 + 0.5);
}

/** Workers AI embeddings come back as OpenAI-style `{ data: [{ index, embedding }] }` or bge-style `{ data: number[][] }`. */
export function parseEmbeddings(result: unknown): number[][] | null {
  const data = (result as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data) || data.length === 0) return null;
  if (Array.isArray(data[0])) return data as number[][];
  const items = data as { index?: number; embedding?: unknown }[];
  if (items.every((d) => Array.isArray(d.embedding))) {
    return [...items].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding as number[]);
  }
  return null;
}

/** Matryoshka truncation + L2 re-normalisation, formatted as pgvector text with 5 decimals. */
export function toVectorText(v: number[], dims = EMBEDDING_DIMS): string {
  const out = v.slice(0, dims);
  let n = 0;
  for (const x of out) n += x * x;
  n = Math.sqrt(n) || 1;
  return `[${out.map((x) => (x / n).toFixed(5)).join(',')}]`;
}
