-- Makes the platform owner a platform admin. Run once per Supabase project, AFTER creating your user in
-- Supabase Dashboard → Authentication → Users → "Add user" (works while sign-ups are disabled).
-- Usage (never commit the address):
--   psql "$SUPABASE_DB_URL" -v owner_email="you@example.com" -f supabase/scripts/bootstrap-admin.sql
\set ON_ERROR_STOP on
insert into public.platform_admins (user_id)
select id from auth.users where lower(email) = lower(:'owner_email')
on conflict do nothing;
select case when count(*) = 1 then 'platform admin set' else 'NO USER FOUND for that email: create it first' end as result
from public.platform_admins pa join auth.users u on u.id = pa.user_id where lower(u.email) = lower(:'owner_email');
