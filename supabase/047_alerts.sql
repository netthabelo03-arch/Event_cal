-- 047: alerts, only after the person says yes (5 Dec 2026).
--
-- Two new kinds of message, both OFF until a person switches them on:
--   new events      when an event is approved (goes live) by an artist or team
--                   the person follows, or by a Host whose earlier event they
--                   held a ticket to;
--   tickets selling when such an event, or one they set a reminder or hold a
--                   ticket for, passes a sales step (the % sold is shown).
-- The day-before email and 2-hours-before notification stay as they are, and
-- get a switch of their own (on, because tapping "Remind me" asked for them).
-- At most one alert a day per person. Sent by the send-reminders job.
--
-- Safe to run more than once. After it: deploy send-reminders.

-- Each person's switches. No row = never asked = nothing is sent.
create table if not exists public.alert_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  new_events boolean not null default false,
  ticket_sales boolean not null default false,
  reminders boolean not null default true,
  asked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.alert_settings enable row level security;
revoke all on public.alert_settings from anon, authenticated;
grant select on public.alert_settings to authenticated;
drop policy if exists "People see their own alert settings" on public.alert_settings;
create policy "People see their own alert settings" on public.alert_settings for select to authenticated
  using ((select auth.uid()) = user_id);

-- Save the caller's switches (this is also the record that they were asked).
create or replace function public.save_alert_settings(p_new_events boolean, p_ticket_sales boolean, p_reminders boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  insert into public.alert_settings (user_id, new_events, ticket_sales, reminders)
  values (caller, coalesce(p_new_events, false), coalesce(p_ticket_sales, false), coalesce(p_reminders, true))
  on conflict (user_id) do update
    set new_events = excluded.new_events, ticket_sales = excluded.ticket_sales, reminders = excluded.reminders, updated_at = now();
end;
$$;
revoke all on function public.save_alert_settings(boolean, boolean, boolean) from public, anon;
grant execute on function public.save_alert_settings(boolean, boolean, boolean) to authenticated;

-- When an event's "new event" alert went out. Events already live are not announced after the fact.
alter table public.events add column if not exists announced_at timestamptz;
update public.events set announced_at = now() where status = 'live' and announced_at is null;

-- Who an event may be announced to, and why: followers of its Host (as an
-- artist) or of a confirmed artist on its line-up, followers of a team that
-- plays in it, and people who held a ticket to an earlier event by the same
-- Host. Never the Host. One row per person, the closest reason first.
create or replace function public.alert_audience(p_event_id uuid)
returns table (user_id uuid, why text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (a.user_id) a.user_id, a.why
    from public.events e
    cross join lateral (
      select f.follower_id as user_id, 'artist'::text as why, 1 as rank
        from public.follows f
       where f.artist_id = e.host_id
          or f.artist_id in (select ea.artist_id from public.event_artists ea where ea.event_id = e.id and ea.status = 'confirmed')
      union all
      select tf.user_id, 'team', 2
        from public.team_follows tf
       where exists (select 1 from unnest(e.teams) t where public.team_key(t) = tf.team_key)
      union all
      select t.owner_id, 'went', 3
        from public.tickets t
        join public.events past on past.id = t.event_id
       where past.host_id = e.host_id and past.id <> e.id and past.starts_at < now()
    ) a
   where e.id = p_event_id and a.user_id <> e.host_id
   order by a.user_id, a.rank;
$$;
revoke all on function public.alert_audience(uuid) from public, anon, authenticated;
grant execute on function public.alert_audience(uuid) to service_role;

-- What the caller would get alerts about: for the list in My reminders.
create or replace function public.my_alert_sources()
returns table (kind text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'artist'::text, coalesce(nullif(p.full_name, ''), 'An artist')
    from public.follows f join public.profiles p on p.id = f.artist_id
   where f.follower_id = auth.uid()
  union all
  select 'team', tf.team_name from public.team_follows tf where tf.user_id = auth.uid()
  union all
  select distinct 'went', e.host_name
    from public.tickets t join public.events e on e.id = t.event_id
   where t.owner_id = auth.uid() and e.starts_at < now() and e.host_id <> auth.uid();
$$;
revoke all on function public.my_alert_sources() from public, anon;
grant execute on function public.my_alert_sources() to authenticated;

-- At most one alert a day per person (South African days). True when today's one is still free; it is then taken.
create table if not exists public.alert_sends (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.alert_sends enable row level security;
revoke all on public.alert_sends from anon, authenticated;

create or replace function public.claim_alert(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.alert_sends (user_id, day)
  values (p_user_id, (now() at time zone 'Africa/Johannesburg')::date)
  on conflict do nothing;
  get diagnostics n = row_count;
  -- Keep the table small.
  delete from public.alert_sends where day < (now() at time zone 'Africa/Johannesburg')::date - 7;
  return n = 1;
end;
$$;
revoke all on function public.claim_alert(uuid) from public, anon, authenticated;
grant execute on function public.claim_alert(uuid) to service_role;

-- The Admin to-do item.
insert into public.admin_tasks (ref, section, title, why, owner, steps, sort, done_at) values
  ('F3', 'Reminders', 'Deploy the alerts job (new events, tickets selling)', 'People can already say yes to alerts in the app, but nothing goes out until the send-reminders function is deployed again with the alerts code, and the email service and phone-notification keys are set.', 'Claude, then You', array['Deploy supabase/functions/send-reminders (index.ts and schedule.js) in Supabase, Edge Functions.', 'Email alerts need RESEND_API_KEY and EMAIL_FROM set under Edge Functions, Secrets.', 'Phone alerts need the three VAPID secrets set there too.', 'Test: follow an artist, say yes, have an admin approve an event by that artist, and check the alert arrives once.']::text[], 95, null)
on conflict (ref) do nothing;
