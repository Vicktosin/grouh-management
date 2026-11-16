-- Runs the urgent-task alarm scheduler every minute from Supabase
-- (works on any Vercel plan; Vercel's own per-minute cron needs Pro).
--
-- 1. Supabase dashboard -> Database -> Extensions: enable "pg_cron" and "pg_net".
-- 2. Replace the two placeholders below, then run this in the SQL editor:
--      https://YOUR-MANAGEMENT-SITE   -> your deployed site, e.g. https://manage.example.com
--      YOUR-CRON-SECRET               -> the same value as CRON_SECRET in Vercel
--    (Don't commit the file with the real secret in it.)
-- Check it: select * from cron.job_run_details order by start_time desc limit 5;
-- Remove it: select cron.unschedule('grouh-urgent-alarms');

select cron.schedule(
  'grouh-urgent-alarms',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-MANAGEMENT-SITE/api/cron/urgent-alarms',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR-CRON-SECRET', 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
  $$
);
