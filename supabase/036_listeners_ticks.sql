-- Monthly listeners and artist ticks.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 035 first. Safe to run again; it does not delete data.
--
-- Listeners: each logged-in person who played an artist's songs in the last
-- 28 days counts once. When a logged-in person plays a song, one row is kept
-- for "this person listened to this artist today" (never which song, never
-- more than one a day). Rows older than 35 days are deleted every night.
-- Nobody can read the rows: only the counts come out. People who are not
-- logged in cannot be told apart, so they are not counted.
--
-- Ticks (only while the artist has 1,000 or more listeners):
--   gold      1,000+ listeners in 28 days
--   platinum  gold, and 100,000+ plays of their songs in total
--   diamond   gold, and 1,000,000+ plays in total
-- The public sees an artist's listener count only once they reach 1,000; the
-- artist (and Admins) always see it.

create table if not exists public.artist_listens (
  listener_id uuid not null references auth.users (id) on delete cascade,
  artist_id uuid not null references auth.users (id) on delete cascade,
  day date not null default ((now() at time zone 'Africa/Johannesburg')::date),
  primary key (artist_id, day, listener_id)
);
alter table public.artist_listens enable row level security;
-- No policies and no grants: rows are only written and counted by the functions below.
revoke all on public.artist_listens from anon, authenticated;

-- A logged-in person played a song: note that they listened to its artist today.
-- An artist playing their own songs is not counted.
create or replace function public.record_listen(p_track_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.artist_listens (listener_id, artist_id)
  select auth.uid(), t.artist_id
    from public.tracks t
   where t.id = p_track_id and t.status = 'live'
     and auth.uid() is not null and t.artist_id <> auth.uid()
  on conflict do nothing;
$$;
revoke all on function public.record_listen(uuid) from public, anon;
grant execute on function public.record_listen(uuid) to authenticated;

create or replace function public.listener_gold() returns integer
language sql immutable set search_path = '' as $$ select 1000; $$;

-- The tick for given numbers. Pure, so it can be checked on its own.
create or replace function public.artist_tick(p_listeners bigint, p_plays bigint) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_listeners, 0) < public.listener_gold() then null
    when coalesce(p_plays, 0) >= 1000000 then 'diamond'
    when coalesce(p_plays, 0) >= 100000 then 'platinum'
    else 'gold'
  end;
$$;

-- Listeners, plays and tick for artists. listeners is shown to everyone only
-- from 1,000; below that, only to the artist and Admins (null for others).
create or replace function public.artist_badges(p_artist_ids uuid[])
returns table (artist_id uuid, listeners bigint, plays bigint, tick text)
language sql
stable
security definer
set search_path = ''
as $$
  with numbers as (
    select a.id as artist_id,
           (select count(distinct l.listener_id) from public.artist_listens l
             where l.artist_id = a.id
               and l.day > (now() at time zone 'Africa/Johannesburg')::date - 28) as listeners,
           (select coalesce(sum(t.play_count), 0) from public.tracks t
             where t.artist_id = a.id and t.status = 'live')::bigint as plays
      from unnest(p_artist_ids) as a(id)
  )
  select n.artist_id,
         case when n.listeners >= public.listener_gold() or n.artist_id = auth.uid() or public.is_admin()
              then n.listeners end,
         n.plays,
         public.artist_tick(n.listeners, n.plays)
    from numbers n;
$$;
revoke all on function public.artist_badges(uuid[]) from public;
grant execute on function public.artist_badges(uuid[]) to anon, authenticated;

-- Every night at 03:20 Johannesburg (01:20 UTC): forget listens older than 35 days.
create extension if not exists pg_cron;
select cron.schedule(
  'forget-old-listens',
  '20 1 * * *',
  $$ delete from public.artist_listens where day < (now() at time zone 'Africa/Johannesburg')::date - 35; $$
);
