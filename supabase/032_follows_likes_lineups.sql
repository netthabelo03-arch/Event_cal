-- Follows, liked songs and who plays at an event.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 031 first. Safe to run again; it does not delete data.
--
-- follows:       a person follows an artist. Each person sees only their own
--                follows; anyone can ask how many followers an artist has
--                (artist_follower_count), never who they are.
-- track_likes:   a person's liked songs. Private to that person.
-- event_artists: artists playing at an event. The event's Host invites an
--                artist; the artist accepts (status 'confirmed') or removes
--                it. Only confirmed artists show to the public, and only
--                while the event itself shows.

-- ---------- follows ----------
create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  artist_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, artist_id),
  constraint follow_not_self check (follower_id <> artist_id)
);
create index if not exists follows_artist_id on public.follows (artist_id);
alter table public.follows enable row level security;

drop policy if exists "People see their own follows" on public.follows;
create policy "People see their own follows"
  on public.follows for select to authenticated
  using ((select auth.uid()) = follower_id);

-- Only artists with music live can be followed.
drop policy if exists "People follow artists as themselves" on public.follows;
create policy "People follow artists as themselves"
  on public.follows for insert to authenticated
  with check (
    (select auth.uid()) = follower_id
    and exists (select 1 from public.tracks t where t.artist_id = follows.artist_id and t.status = 'live')
  );

drop policy if exists "People unfollow as themselves" on public.follows;
create policy "People unfollow as themselves"
  on public.follows for delete to authenticated
  using ((select auth.uid()) = follower_id);

revoke all on public.follows from anon, authenticated;
grant select, delete on public.follows to authenticated;
grant insert (follower_id, artist_id) on public.follows to authenticated;

create or replace function public.artist_follower_count(p_artist_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.follows where artist_id = p_artist_id;
$$;
revoke all on function public.artist_follower_count(uuid) from public;
grant execute on function public.artist_follower_count(uuid) to anon, authenticated;

-- ---------- liked songs ----------
create table if not exists public.track_likes (
  user_id uuid not null references auth.users (id) on delete cascade,
  track_id uuid not null references public.tracks (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, track_id)
);
create index if not exists track_likes_track_id on public.track_likes (track_id);
alter table public.track_likes enable row level security;

drop policy if exists "People see their own likes" on public.track_likes;
create policy "People see their own likes"
  on public.track_likes for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "People like live songs as themselves" on public.track_likes;
create policy "People like live songs as themselves"
  on public.track_likes for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.tracks t where t.id = track_likes.track_id and t.status = 'live')
  );

drop policy if exists "People unlike as themselves" on public.track_likes;
create policy "People unlike as themselves"
  on public.track_likes for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.track_likes from anon, authenticated;
grant select, delete on public.track_likes to authenticated;
grant insert (user_id, track_id) on public.track_likes to authenticated;

-- ---------- who plays at an event ----------
create table if not exists public.event_artists (
  event_id uuid not null references public.events (id) on delete cascade,
  artist_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'confirmed')),
  created_at timestamptz not null default now(),
  primary key (event_id, artist_id)
);
create index if not exists event_artists_artist_id on public.event_artists (artist_id);
alter table public.event_artists enable row level security;

-- The public sees confirmed artists of events they can see (live, not ended:
-- the events table's own rules decide that).
drop policy if exists "Anyone sees confirmed artists of events they can see" on public.event_artists;
create policy "Anyone sees confirmed artists of events they can see"
  on public.event_artists for select to anon, authenticated
  using (status = 'confirmed' and exists (select 1 from public.events e where e.id = event_artists.event_id));

drop policy if exists "Hosts see the artists of their events" on public.event_artists;
create policy "Hosts see the artists of their events"
  on public.event_artists for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_artists.event_id and e.host_id = (select auth.uid())));

drop policy if exists "Artists see their own invites" on public.event_artists;
create policy "Artists see their own invites"
  on public.event_artists for select to authenticated
  using ((select auth.uid()) = artist_id);

drop policy if exists "Admins see all event artists" on public.event_artists;
create policy "Admins see all event artists"
  on public.event_artists for select to authenticated
  using ((select public.is_admin()));

-- A Host invites artists who have music live to their own events. An invite
-- always starts as 'invited'.
drop policy if exists "Hosts invite artists to their events" on public.event_artists;
create policy "Hosts invite artists to their events"
  on public.event_artists for insert to authenticated
  with check (
    status = 'invited'
    and exists (select 1 from public.events e where e.id = event_artists.event_id and e.host_id = (select auth.uid()))
    and exists (select 1 from public.tracks t where t.artist_id = event_artists.artist_id and t.status = 'live')
  );

-- Only the invited artist can accept.
drop policy if exists "Artists accept their invites" on public.event_artists;
create policy "Artists accept their invites"
  on public.event_artists for update to authenticated
  using ((select auth.uid()) = artist_id)
  with check ((select auth.uid()) = artist_id and status = 'confirmed');

-- The Host or the artist can take the artist off the event.
drop policy if exists "Hosts and artists remove an artist" on public.event_artists;
create policy "Hosts and artists remove an artist"
  on public.event_artists for delete to authenticated
  using (
    (select auth.uid()) = artist_id
    or exists (select 1 from public.events e where e.id = event_artists.event_id and e.host_id = (select auth.uid()))
  );

revoke all on public.event_artists from anon, authenticated;
grant select on public.event_artists to anon, authenticated;
grant delete on public.event_artists to authenticated;
grant insert (event_id, artist_id, status) on public.event_artists to authenticated;
grant update (status) on public.event_artists to authenticated;
