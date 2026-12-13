do $dry$
declare c text; n int;
begin
  execute $ddl$
-- 056: the 6 changing digits on a ticket are worked out with standard TOTP
-- (RFC 6238: HMAC-SHA-1, a 45-second step, 6 digits, the ticket's secret read
-- as hex), so Google Wallet can show the same changing code on a saved ticket
-- (owner's decision, 13 Dec 2026). Before this the digits came from sha256.
-- The app (src/tickets/live.js) works them out the same way.
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.

create or replace function public.ticket_live_code(p_secret text, p_window bigint) returns text
language sql immutable set search_path = ''
as $$
  with mac as (
    select extensions.hmac(int8send(p_window), decode(p_secret, 'hex'), 'sha1') as m
  ), cut as (
    select m, get_byte(m, 19) & 15 as at from mac
  )
  select lpad(((
      (get_byte(m, at) & 127)::bigint * 16777216
    + get_byte(m, at + 1)::bigint * 65536
    + get_byte(m, at + 2)::bigint * 256
    + get_byte(m, at + 3)::bigint) % 1000000)::text, 6, '0')
  from cut;
$$;
revoke all on function public.ticket_live_code(text, bigint) from public, anon, authenticated;

-- The Admin to-do item for saving tickets to the phone's wallet.
insert into public.admin_tasks (ref, section, title, why, owner, steps, sort, done_at) values
  ('F5', 'Planned features', 'Set up Google Wallet and Apple Wallet for tickets (built, switched off)', 'Goers can save a ticket to their phone''s wallet. Google Wallet shows the same code, changing every 45 seconds. Apple Wallet cannot show a changing code, so the iPhone card has the event and a link to My tickets. Both need accounts of the company''s own.', 'You, then Claude', array[
    'Google: create an issuer account in the Google Pay & Wallet Console (free) and ask for publishing access',
    'Google: in Google Cloud, make a service account, give it access in the Wallet Console, and download its JSON key',
    'Apple: join the Apple Developer Program as MYD Studio (Pty) Ltd (yearly fee), then make a Pass Type ID and its certificate',
    'Put the secrets in Supabase (Edge Functions, Secrets): GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_SERVICE_ACCOUNT, APPLE_PASS_TYPE_ID, APPLE_TEAM_ID, APPLE_PASS_CERT, APPLE_PASS_KEY, APPLE_WWDR_CERT, WALLET_LINK_SECRET',
    'Deploy the wallet function with Verify JWT off, then set GOOGLE_WALLET_ON and APPLE_WALLET_ON to true in src/config.js'], 216, null)
on conflict (ref) do nothing;

$ddl$;
  -- RFC 6238 test values (secret "12345678901234567890", 30-second steps), last 6 digits.
  c := public.ticket_live_code('3132333435363738393031323334353637383930', 1);
  if c <> '287082' then raise exception 'DRYRUN FAIL: t=59 gave %', c; end if;
  c := public.ticket_live_code('3132333435363738393031323334353637383930', 37037036);
  if c <> '081804' then raise exception 'DRYRUN FAIL: t=1111111109 gave %', c; end if;
  c := public.ticket_live_code('3132333435363738393031323334353637383930', 66666666);
  if c <> '279037' then raise exception 'DRYRUN FAIL: t=2000000000 gave %', c; end if;
  select count(*) into n from public.admin_tasks where ref = 'F5';
  if n <> 1 then raise exception 'DRYRUN FAIL: no F5'; end if;
  raise exception 'DRYRUN OK: 056 gives the RFC 6238 values, F5 added, nothing kept';
end $dry$;
