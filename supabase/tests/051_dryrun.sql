do $dry$
declare tr uuid; artist uuid; ev uuid; host uuid; s uuid; n integer; m integer; d integer; notes text := '';
begin
  execute $ddl$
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

$ddl$;

  select t.id, t.artist_id, t.play_count into tr, artist, n from public.tracks t where t.status = 'live' limit 1;
  select e.id, e.host_id, e.view_count into ev, host, m from public.events e where e.status = 'live' limit 1;
  select p.id into s from public.profiles p where p.id <> coalesce(artist, '00000000-0000-0000-0000-000000000000') and p.id <> coalesce(host, '00000000-0000-0000-0000-000000000000') limit 1;
  if s is null then raise exception 'DRYRUN: nobody to test with'; end if;

  if tr is not null then
    perform set_config('request.jwt.claims', '{}', true);
    perform public.record_play(tr); perform public.record_play(tr);
    if (select play_count from public.tracks where id = tr) <> n then raise exception 'DRYRUN FAIL: a visitor was counted'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', artist)::text, true);
    perform public.record_play(tr);
    if (select play_count from public.tracks where id = tr) <> n then raise exception 'DRYRUN FAIL: own play counted'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
    perform public.record_play(tr);
    if (select play_count from public.tracks where id = tr) <> n + 1 then raise exception 'DRYRUN FAIL: first play not counted'; end if;
    for i in 1..50 loop perform public.record_play(tr); end loop;
    if (select play_count from public.tracks where id = tr) <> n + 1 then raise exception 'DRYRUN FAIL: repeat plays counted'; end if;
    notes := notes || ' plays-ok';
  else notes := notes || ' (no live track)'; end if;

  if ev is not null then
    select coalesce((select views from public.event_view_days where event_id = ev and day = (now() at time zone 'Africa/Johannesburg')::date), 0) into d;
    perform set_config('request.jwt.claims', '{}', true);
    perform public.record_view(ev);
    perform set_config('request.jwt.claims', json_build_object('sub', host)::text, true);
    perform public.record_view(ev);
    if (select view_count from public.events where id = ev) <> m then raise exception 'DRYRUN FAIL: visitor or own view counted'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
    for i in 1..50 loop perform public.record_view(ev); end loop;
    if (select view_count from public.events where id = ev) <> m + 1 then raise exception 'DRYRUN FAIL: views %', (select view_count from public.events where id = ev) - m; end if;
    if (select views from public.event_view_days where event_id = ev and day = (now() at time zone 'Africa/Johannesburg')::date) <> d + 1 then raise exception 'DRYRUN FAIL: day views'; end if;
    notes := notes || ' views-ok';
  else notes := notes || ' (no live event)'; end if;

  perform set_config('role', 'authenticated', true);
  begin select count(*) into n from public.counted_today; raise exception 'DRYRUN FAIL: people can read who was counted';
  exception when insufficient_privilege then null; end;
  perform set_config('role', 'postgres', true);
  if (select count(*) from cron.job where jobname = 'forget-old-counts') <> 1 then raise exception 'DRYRUN FAIL: clean-up job'; end if;
  raise exception 'DRYRUN OK: fair counts.%', notes;

end $dry$;