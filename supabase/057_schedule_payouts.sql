-- 057: run the Host payouts every 15 minutes.
-- Run this ONLY after 056 is run and the release-payouts Edge Function is deployed.
-- It uses the project_url and secret_key already stored in Vault for the
-- reminders (005), so there is nothing to fill in. Running it again replaces the job.
--
-- With a 1-hour setting, a Trusted Host is paid between 1 hour and
-- 1 hour 15 minutes after the event ends (plus however long the bank takes).

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

select cron.schedule(
  'release-payouts',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/release-payouts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id;
  $$
);

-- To stop the payouts (for example while checking something):  select cron.unschedule('release-payouts');
