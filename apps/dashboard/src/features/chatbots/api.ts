import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Appearance, Chatbot, ChatbotPatch, Domain, LeadSettings } from './types';

/**
 * Chatbot configuration is read and written straight from the browser with the user's session.
 * Postgres RLS + column grants decide what's allowed (owner/admin of an active org; no server-only columns).
 */
const BOT_COLUMNS = 'id, org_id, public_id, name, description, purpose, tone, languages, reply_language_policy, welcome_message, fallback_behavior, custom_instructions, is_active, test_mode, created_at, updated_at';

function friendlyDbError(error: { message: string; code?: string }): Error {
  if (error.message.includes('plan limit reached')) return new Error('Your plan’s chatbot limit is reached. Delete a chatbot or ask us for a higher limit.');
  if (error.code === '42501' || error.message.includes('row-level security')) return new Error("You don't have permission to change this. Only workspace owners and admins can.");
  if (error.code === '23505') return new Error('That already exists.');
  if (error.code === '23514') return new Error('One of the values is not allowed. Check the form and try again.');
  return new Error(error.message);
}
async function run<T>(p: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw friendlyDbError(error);
  return data;
}

export function useChatbots(orgId: string | undefined) {
  return useQuery({
    queryKey: ['chatbots', orgId],
    enabled: !!orgId,
    queryFn: () => run(supabase.from('chatbots').select(BOT_COLUMNS).eq('org_id', orgId!).is('deleted_at', null)
      .order('created_at', { ascending: true })) as Promise<Chatbot[]>,
  });
}

export function useChatbot(id: string | undefined) {
  return useQuery({
    queryKey: ['chatbot', id],
    enabled: !!id,
    queryFn: () => run(supabase.from('chatbots').select(BOT_COLUMNS).eq('id', id!).is('deleted_at', null).maybeSingle()) as Promise<Chatbot | null>,
  });
}

export function useCreateChatbot(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; description?: string }) =>
      run(supabase.from('chatbots').insert({ org_id: orgId, name: input.name.trim(), description: input.description?.trim() || null })
        .select('id').single()) as Promise<{ id: string }>,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['chatbots', orgId] }),
  });
}

export function useUpdateChatbot(bot: Chatbot | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ChatbotPatch) => run(supabase.from('chatbots').update(patch).eq('id', bot!.id).select('id')).then((rows) => {
      if (!rows?.length) throw new Error("You don't have permission to change this. Only workspace owners and admins can.");
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['chatbot', bot!.id] });
      qc.invalidateQueries({ queryKey: ['chatbots', bot!.org_id] });
    },
  });
}

export function useDuplicateChatbot(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (botId: string) => run(supabase.rpc('duplicate_chatbot', { p_bot: botId })) as Promise<string>,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['chatbots', orgId] }),
  });
}

export function useAppearance(botId: string | undefined) {
  return useQuery({
    queryKey: ['appearance', botId],
    enabled: !!botId,
    queryFn: () => run(supabase.from('chatbot_appearance').select('bot_id, brand_color, header_color, text_color, avatar_path, position, button_style, radius, theme, intro_message, suggested_questions').eq('bot_id', botId!).single()) as Promise<Appearance>,
  });
}
export function useUpdateAppearance(botId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<Appearance, 'bot_id'>>) =>
      run(supabase.from('chatbot_appearance').update(patch).eq('bot_id', botId!).select('bot_id')).then((rows) => {
        if (!rows?.length) throw new Error("You don't have permission to change this.");
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['appearance', botId] }),
  });
}

export function useLeadSettings(botId: string | undefined) {
  return useQuery({
    queryKey: ['lead-settings', botId],
    enabled: !!botId,
    queryFn: () => run(supabase.from('chatbot_lead_settings').select('bot_id, mode, after_n_messages, fields, consent_text, destination').eq('bot_id', botId!).single()) as Promise<LeadSettings>,
  });
}
export function useUpdateLeadSettings(botId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Omit<LeadSettings, 'bot_id'>>) =>
      run(supabase.from('chatbot_lead_settings').update(patch).eq('bot_id', botId!).select('bot_id')).then((rows) => {
        if (!rows?.length) throw new Error("You don't have permission to change this.");
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lead-settings', botId] }),
  });
}

export function useDomains(botId: string | undefined) {
  return useQuery({
    queryKey: ['domains', botId],
    enabled: !!botId,
    queryFn: () => run(supabase.from('chatbot_domains').select('id, bot_id, hostname, allow_subdomains, verified_at, first_seen_at, created_at')
      .eq('bot_id', botId!).order('created_at')) as Promise<Domain[]>,
  });
}
export function useAddDomain(bot: Chatbot | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { hostname: string; allow_subdomains: boolean }) =>
      run(supabase.from('chatbot_domains').insert({ org_id: bot!.org_id, bot_id: bot!.id, ...input }).select('id')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['domains', bot!.id] }),
  });
}
export function useRemoveDomain(botId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => run(supabase.from('chatbot_domains').delete().eq('id', id).select('id')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['domains', botId] }),
  });
}
