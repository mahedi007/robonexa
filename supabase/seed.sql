-- Seed: plans + platform settings only. No tenant data, no personal data.
-- The platform owner's admin row is created by supabase/scripts/bootstrap-admin.sql (owner email passed at run time).

insert into public.plans (code, name, is_public, limits, features) values (
  'beta', 'Beta', false,
  '{
    "chatbots": 1, "websites": 1, "conversations_month": 100, "ai_replies_month": 400, "ai_replies_day": 30,
    "ai_replies_per_conversation": 15, "indexed_pages": 20, "documents": 5, "storage_bytes": 26214400,
    "shopify_products": 500, "integration_actions_month": 300, "team_members": 2, "api_actions": 3,
    "message_retention_days": 90
  }'::jsonb,
  '{"shopify": true, "hubspot": true, "generic_api": true}'::jsonb
) on conflict (code) do update set limits = excluded.limits, features = excluded.features;

insert into public.platform_settings (key, value) values
  ('branding', '{"name": "RoboNexa", "shortName": "RoboNexa", "poweredByText": "Powered by RoboNexa"}'::jsonb),
  ('registration', '{"mode": "invite_only", "team_invites_require_admin_approval": true, "default_plan": "beta", "max_orgs_per_user": 1}'::jsonb),
  ('email', '{"delivery_mode": "manual_link"}'::jsonb),
  ('languages', '{"supported": ["en", "bn", "bn-Latn"], "default_reply_policy": "mirror"}'::jsonb),
  ('ai', '{
     "daily_neuron_budget": 9000, "kill_switch": false,
     "models": {
       "economy": "@cf/ibm-granite/granite-4.0-h-micro",
       "balanced": "@cf/zai-org/glm-4.7-flash",
       "tools": "@cf/zai-org/glm-4.7-flash",
       "embedding": "@cf/google/embeddinggemma-2"
     },
     "embedding_dims": 512,
     "routing": {
       "en": "@cf/ibm-granite/granite-4.0-h-micro",
       "bn": "@cf/zai-org/glm-4.7-flash",
       "bn-Latn": "@cf/zai-org/glm-4.7-flash",
       "mixed": "@cf/zai-org/glm-4.7-flash"
     },
     "max_output_tokens": 450,
     "models_status": "embedding locked 2026-11-29 (docs/eval/embeddings-2026-11-29.md); chat models are candidates until the Phase 3 eval"
   }'::jsonb)
on conflict (key) do nothing;
