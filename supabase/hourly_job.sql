-- HangTag: run the evening job every hour, so everyone gets their reminder at 8 pm their time
-- (Vercel's free plan can only run it once a day). Supabase calls the website each hour.
--
-- BEFORE RUNNING: replace PASTE_YOUR_CRON_SECRET_HERE below with the CRON_SECRET you put in Vercel
-- (keep the quotes). Then run once in Supabase → SQL Editor. Running it again just updates it.
-- To check it's working: Supabase → Integrations → Cron → hangtag-hourly → recent runs.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'hangtag-hourly',
  '7 * * * *', -- 7 minutes past every hour
  $$
  select net.http_get(
    url := 'https://personalcloset.vercel.app/api/cron/daily',
    headers := jsonb_build_object('authorization', 'Bearer PASTE_YOUR_CRON_SECRET_HERE'),
    timeout_milliseconds := 60000
  );
  $$
);
