-- 042: liking an event (4 Dec 2026).
--
-- event_likes:        one like per person per live event. A person sees and
--                     removes only their own likes.
-- event_like_counts:  how many likes each of the given live events has. Open
--                     to everyone (the feed and the event page show the number).
-- most_liked_events:  for Admins, the most liked live events.

create table if not exists public.event_likes (
  user_id    uuid not null references auth.users (id) on delete cascade,
  event_id   uuid not null references public.events (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index if not exists event_likes_event_id on public.event_likes (event_id);
alter table public.event_likes enable row level security;

drop policy if exists "People see their own event likes" on public.event_likes;
create policy "People see their own event likes"
  on public.event_likes for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "People like live events as themselves" on public.event_likes;
create policy "People like live events as themselves"
  on public.event_likes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.events e where e.id = event_likes.event_id and e.status = 'live')
  );

drop policy if exists "People unlike events as themselves" on public.event_likes;
create policy "People unlike events as themselves"
  on public.event_likes for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.event_likes from anon, authenticated;
grant select, insert, delete on public.event_likes to authenticated;

-- Numbers only, never who liked: likes for the given events that are live
-- (the Host and Admins also get their events that are not live).
create or replace function public.event_like_counts(p_event_ids uuid[])
returns table (event_id uuid, likes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, (select count(*) from public.event_likes l where l.event_id = e.id)
    from public.events e
   where e.id = any (p_event_ids)
     and (e.status = 'live' or e.host_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.event_like_counts(uuid[]) from public;
grant execute on function public.event_like_counts(uuid[]) to anon, authenticated;

-- For Admins: the most liked live events.
create or replace function public.most_liked_events(p_limit integer default 20)
returns table (event_id uuid, title text, host_name text, starts_at timestamptz, likes bigint, views bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admins_only' using errcode = '42501'; end if;
  return query
    select e.id, e.title, e.host_name, e.starts_at, count(l.user_id), coalesce(e.view_count, 0)::bigint
      from public.events e
      join public.event_likes l on l.event_id = e.id
     where e.status = 'live'
     group by e.id
     order by count(l.user_id) desc, e.title
     limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;
revoke all on function public.most_liked_events(integer) from public, anon;
grant execute on function public.most_liked_events(integer) to authenticated;
