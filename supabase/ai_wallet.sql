-- HangTag: the AI wallet (Me → AI budget).
-- Run once in Supabase → SQL Editor. Safe to run again.
--
-- The site owner enters each Google AI Studio top-up here; HangTag counts down from it as
-- AI is used, oldest top-up first, and a top-up's unused part expires after 12 months (like
-- Google's prepaid credits). "Correct the balance" adds a correction so it matches AI Studio.
-- Only the server reads and writes it (no access for signed-in users directly).

create table if not exists public.ai_wallet (
  id bigint generated always as identity primary key,
  amount_usd numeric(12, 4) not null,                    -- a top-up (more than 0) or a correction (+/-)
  kind text not null default 'topup' check (kind in ('topup', 'correction')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);
alter table public.ai_wallet enable row level security; -- no policies: the server only
grant all on public.ai_wallet to service_role;
grant usage, select on all sequences in schema public to service_role;

-- When the default allowance last changed (savings for people on the default start from then).
alter table public.ai_settings add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_ai_default(lim numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can change allowances.'; end if;
  if lim is not null and (lim < 0 or lim > 10000) then raise exception 'That amount is out of range.'; end if;
  update ai_settings set default_limit_usd = lim, updated_at = now() where id;
end $$;
revoke all on function public.set_ai_default(numeric) from public, anon;
grant execute on function public.set_ai_default(numeric) to authenticated;

-- Spending added up by the database (reading every row would stop at 1000 rows).
create or replace function public.ai_spend_by_day(since timestamptz)
returns table (day date, cost numeric) language sql stable set search_path = public as $$
  select (created_at at time zone 'utc')::date, sum(cost_usd)
    from ai_usage where created_at >= since group by 1 order by 1;
$$;
create or replace function public.ai_spend_by_person(since timestamptz)
returns table (user_id uuid, month date, cost numeric) language sql stable set search_path = public as $$
  select user_id, date_trunc('month', created_at at time zone 'utc')::date, sum(cost_usd)
    from ai_usage where created_at >= since group by 1, 2;
$$;
revoke all on function public.ai_spend_by_day(timestamptz) from public, anon, authenticated;
revoke all on function public.ai_spend_by_person(timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_by_day(timestamptz) to service_role;
grant execute on function public.ai_spend_by_person(timestamptz) to service_role;
