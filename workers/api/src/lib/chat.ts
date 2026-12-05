/**
 * One visitor turn (docs/ai-rag.md §4):
 * detect language → store message → AI allowed? → embed + retrieve → grounding gate →
 * reserve budget → model → citations/link clean-up → store reply + settle cost.
 * Every exit path stores an assistant message and settles any reservation.
 */
import {
  approxTokens, buildChatMessages, cannedReply, chatRequest, detectLanguage, EMBED_QUERY_PREFIX, estimateTurnNeurons,
  finalizeAnswer, hasLeadIntent, isSmallTalk, MODELS, neuronsFor, parseChatOutput, parseEmbeddings, pickChatModel,
  promptTokens, resolveReplyLanguage, toBanglaVariant, toVectorText, type Citation,
} from '@robonexa/ai-engine';
import type { Language } from '@robonexa/shared';
import type { AiPort, ChatFinishInput, WidgetBot, WidgetRepo } from './ports';

export interface ChatInput { message: string; conversationId: string | null; pageUrl: string | null }
export interface ChatReply {
  conversationId: string;
  reply: string;
  citations: Citation[];
  lang: Language;
  kind: ChatFinishInput['kind'];
  offerLead: boolean;
}

const MIN_CONTEXT_SIMILARITY_RATIO = 0.6; // chunks far below the best match add noise, not facts

/** Short follow-ups ("ar Chittagong?") are retrieved together with the previous question. */
export function retrievalQuery(message: string, history: { role: string; content: string }[]): string {
  const words = message.trim().split(/\s+/).length;
  if (words > 5) return message;
  const prevUser = [...history].reverse().find((h) => h.role === 'user');
  return prevUser ? `${prevUser.content.slice(0, 300)} ${message}` : message;
}

export async function chatTurn(repo: WidgetRepo, ai: AiPort, bot: WidgetBot, input: ChatInput, visitorHash: string, now = () => Date.now()): Promise<ChatReply> {
  const t0 = now();
  const first = detectLanguage(input.message);
  const begin = await repo.chatBegin({
    botId: bot.id, visitorHash, conversationId: input.conversationId, message: input.message,
    lang: first.mixed ? 'mixed' : first.lang, pageUrl: input.pageUrl,
  });
  const detected = detectLanguage(input.message, { previous: begin.previous_lang });
  const replyLang = resolveReplyLanguage(bot.reply_language_policy, detected.lang, bot.languages, begin.previous_lang);
  const offerContact = bot.fallback_behavior?.offer_contact !== false;
  const leadMode = bot.lead?.mode ?? 'on_intent';
  const intentLead = leadMode === 'on_intent' ? hasLeadIntent(input.message)
    : leadMode === 'after_n_messages' ? begin.user_message_count >= (bot.lead?.after_n_messages ?? 3) : false;

  let embedNeurons = 0;
  let topScore: number | null = null;
  const finish = async (kind: ChatFinishInput['kind'], text: string, extra: Partial<ChatFinishInput> & { citations?: Citation[]; offerLead?: boolean } = {}): Promise<ChatReply> => {
    const citations = extra.citations ?? [];
    await repo.chatFinish({
      conversationId: begin.conversation_id, kind, content: text, lang: replyLang,
      citations: citations.length ? citations : null, model: extra.model ?? null,
      promptTokens: extra.promptTokens ?? null, completionTokens: extra.completionTokens ?? null,
      neurons: extra.neurons ?? embedNeurons, latencyMs: now() - t0, topScore,
      reservedDay: extra.reservedDay ?? null, reserved: extra.reserved ?? null,
    });
    return { conversationId: begin.conversation_id, reply: text, citations, lang: replyLang, kind, offerLead: extra.offerLead ?? false };
  };

  const status = await repo.aiStatus();
  if (!status.enabled) return finish('no_ai', cannedReply('ai_unavailable', replyLang), { offerLead: true });

  // Retrieval
  const query = retrievalQuery(input.message, begin.history);
  let vector: number[];
  try {
    const out = parseEmbeddings({ data: await ai.embed([EMBED_QUERY_PREFIX + query]) }) ?? [];
    if (!out[0]) throw new Error('empty embedding');
    vector = out[0];
  } catch {
    return finish('error', cannedReply('error', replyLang));
  }
  embedNeurons = neuronsFor(MODELS.embedding, approxTokens(query) + 8, 0);
  const match = await repo.match(bot.id, toVectorText(vector), query, toBanglaVariant(query), 6);
  topScore = match.top_similarity;
  const grounded = match.chunks.length > 0 && match.top_similarity >= bot.grounding_threshold;
  const smallTalk = isSmallTalk(input.message);
  if (!grounded && !smallTalk) {
    return finish('fallback', cannedReply('not_in_knowledge', replyLang, bot.fallback_behavior?.message), { offerLead: offerContact || intentLead });
  }

  const floor = match.top_similarity * MIN_CONTEXT_SIMILARITY_RATIO;
  const sources = grounded
    ? match.chunks.filter((c) => c.similarity >= floor || c.similarity === 0).slice(0, 6)
      .map((c) => ({ title: c.title, url: c.url, headingPath: c.heading_path, content: c.content }))
    : [];
  const mode = grounded ? 'grounded' : 'smalltalk';
  const model = pickChatModel(status.settings, replyLang, bot.model_profile);
  const maxOut = Math.min(Math.max(Number(status.settings.max_output_tokens ?? 450), 100), 1000);
  const messages = buildChatMessages({
    bot: { name: bot.name, description: bot.description, purpose: bot.purpose, tone: bot.tone, customInstructions: bot.custom_instructions },
    replyLang, sources, history: begin.history, message: input.message, mode,
  });
  const estimate = estimateTurnNeurons(model, promptTokens(messages), maxOut) + embedNeurons;
  const reservation = await repo.reserve(bot.org_id, begin.conversation_id, begin.ai_message_count === 0, estimate);
  if (!reservation.ok) return finish('no_ai', cannedReply('ai_unavailable', replyLang), { offerLead: true });
  const reserved = { reservedDay: reservation.day ?? null, reserved: estimate };

  let text = '';
  let pt: number | null = null;
  let ct: number | null = null;
  try {
    const out = parseChatOutput(await ai.chat(model, chatRequest(model, messages, maxOut)));
    text = out.text;
    pt = out.promptTokens ?? promptTokens(messages);
    ct = out.completionTokens ?? approxTokens(out.text);
  } catch {
    return finish('error', cannedReply('error', replyLang), { ...reserved, model });
  }
  const neurons = neuronsFor(model, pt, ct) + embedNeurons;
  if (!text) return finish('error', cannedReply('error', replyLang), { ...reserved, model, promptTokens: pt, completionTokens: ct, neurons });

  const allowedHosts = bot.domains.map((d) => d.hostname);
  const final = finalizeAnswer(text, sources.map((s) => ({ title: s.title, url: s.url })), allowedHosts);
  // A grounded answer without any source tag is usually "I don't know": offer the contact form.
  const offerLead = intentLead || (grounded && final.citations.length === 0 && offerContact);
  return finish(mode === 'grounded' ? 'ai' : 'smalltalk', final.text || cannedReply('not_in_knowledge', replyLang, bot.fallback_behavior?.message), {
    ...reserved, model, promptTokens: pt, completionTokens: ct, neurons, citations: final.citations, offerLead,
  });
}
