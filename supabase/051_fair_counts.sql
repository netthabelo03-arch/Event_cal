-- 051: plays and views that cannot be pushed up by a script (security review S-3).
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.
--
-- Before: every call of record_play or record_view added one, with no sign-in
-- and no limit, so anyone with a short script could add thousands. Those
-- numbers feed Trending, artist badges and the figures in an artist's About.
--
-- Now a play or a view counts when all of these are true:
--   * the person is signed in (an account needs a confirmed email address);
--   * it is their first of that track or event today;
--   * it is not their own track or event.
-- Anything else is quietly ignored: no error, the song still plays and the
-- event still opens.
--
-- What this costs: people browsing without an account are no longer counted,
-- so totals grow more slowly. What it buys: every count is a real account,
-- and cheating needs a confirmed email address for each extra count.
-- Counts already recorded are kept as they are.

create table if not exists public.counted_today (
  kind text not null check (kind in ('play', 'view')),
  item_id uuid not null,
  person_id uuid not null references auth.users (id) on delete cascade,
  day date not null default ((now() at time zone 'Africa/Johannesburg')::date),
  primary key (kind, item_id, person_id, day)
);
create index if not exists counted_today_person on public.counted_today (person_id);
alter table public.counted_today enable row level security;
-- No policies and no grants: rows are written only by the two functions below.
revoke all on public.counted_today from anon, authenticated;

create or replace function public.record_play(p_track_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  owner uuid;
  fresh integer;
begin
  if caller is null then return; end if;
  select t.artist_id into owner from public.tracks t where t.id = p_track_id and t.status = 'live';
  if not found or owner = caller then return; end if;
  insert into public.counted_today (kind, item_id, person_id) values ('play', p_track_id, caller)
    on conflict do nothing;
  get diagnostics fresh = row_count;
  if fresh = 0 then return; end if;
  update public.tracks set play_count = play_count + 1 where id = p_track_id;
end;
$$;
revoke all on function public.record_play(uuid) from public;
grant execute on function public.record_play(uuid) to anon, authenticated;

create or replace function public.record_view(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  owner uuid;
  fresh integer;
begin
  if caller is null then return; end if;
  select e.host_id into owner from public.events e where e.id = p_event_id and e.status = 'live';
  if not found or owner = caller then return; end if;
  insert into public.counted_today (kind, item_id, person_id) values ('view', p_event_id, caller)
    on conflict do nothing;
  get diagnostics fresh = row_count;
  if fresh = 0 then return; end if;
  update public.events set view_count = view_count + 1 where id = p_event_id;
  insert into public.event_view_days (event_id, day, views)
  values (p_event_id, (now() at time zone 'Africa/Johannesburg')::date, 1)
  on conflict (event_id, day) do update set views = public.event_view_days.views + 1;
end;
$$;
revoke all on function public.record_view(uuid) from public;
grant execute on function public.record_view(uuid) to anon, authenticated;

-- Every night at 03:25 Johannesburg (01:25 UTC): forget who was counted more than 35 days ago.
create extension if not exists pg_cron;
select cron.schedule(
  'forget-old-counts',
  '25 1 * * *',
  $$ delete from public.counted_today where day < (now() at time zone 'Africa/Johannesburg')::date - 35; $$
);
