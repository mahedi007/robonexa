-- Phase 3a: chatbot management helpers.

-- Every chatbot gets its appearance + lead-capture rows automatically (no partially configured bots).
create or replace function app.chatbot_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chatbot_appearance (bot_id, org_id) values (new.id, new.org_id) on conflict do nothing;
  insert into public.chatbot_lead_settings (bot_id, org_id) values (new.id, new.org_id) on conflict do nothing;
  return new;
end $$;
create trigger chatbots_defaults after insert on public.chatbots
  for each row execute function app.chatbot_defaults();

-- Backfill for any chatbot created before this migration
insert into public.chatbot_appearance (bot_id, org_id) select id, org_id from public.chatbots on conflict do nothing;
insert into public.chatbot_lead_settings (bot_id, org_id) select id, org_id from public.chatbots on conflict do nothing;

-- Duplicate a chatbot's configuration (not its knowledge, conversations or domains).
-- Plan limits still apply through the chatbots_limit trigger.
create or replace function app.duplicate_chatbot(p_bot uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_src public.chatbots%rowtype;
  v_new uuid;
begin
  select * into v_src from public.chatbots where id = p_bot and deleted_at is null;
  if not found or not app.can_manage_org(v_src.org_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into public.chatbots (org_id, name, description, purpose, tone, languages, reply_language_policy,
    welcome_message, fallback_behavior, custom_instructions, model_profile, is_active, test_mode, created_by)
  values (v_src.org_id, left(v_src.name || ' (copy)', 80), v_src.description, v_src.purpose, v_src.tone, v_src.languages,
    v_src.reply_language_policy, v_src.welcome_message, v_src.fallback_behavior, v_src.custom_instructions,
    v_src.model_profile, false, true, auth.uid())
  returning id into v_new;

  update public.chatbot_appearance a set
    brand_color = s.brand_color, header_color = s.header_color, text_color = s.text_color, avatar_path = s.avatar_path,
    position = s.position, button_style = s.button_style, radius = s.radius, theme = s.theme,
    intro_message = s.intro_message, suggested_questions = s.suggested_questions
  from public.chatbot_appearance s where s.bot_id = p_bot and a.bot_id = v_new;

  update public.chatbot_lead_settings l set
    mode = s.mode, after_n_messages = s.after_n_messages, fields = s.fields, consent_text = s.consent_text,
    destination = s.destination
  from public.chatbot_lead_settings s where s.bot_id = p_bot and l.bot_id = v_new;

  perform app.audit(v_src.org_id, auth.uid(), 'user', 'chatbot.duplicated', 'chatbot', v_new::text,
                    jsonb_build_object('source', p_bot));
  return v_new;
end $$;

create or replace function public.duplicate_chatbot(p_bot uuid) returns uuid
language sql security invoker set search_path = '' as $$ select app.duplicate_chatbot(p_bot) $$;

-- Appearance and lead settings rows are created by the trigger; clients may only update them.
revoke insert, delete on public.chatbot_appearance, public.chatbot_lead_settings from authenticated;

revoke execute on function app.chatbot_defaults(), app.duplicate_chatbot(uuid), public.duplicate_chatbot(uuid)
  from public, anon, authenticated;
grant execute on function app.duplicate_chatbot(uuid), public.duplicate_chatbot(uuid) to authenticated;
grant execute on function app.chatbot_defaults(), app.duplicate_chatbot(uuid), public.duplicate_chatbot(uuid) to service_role;
