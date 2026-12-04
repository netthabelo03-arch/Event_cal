-- 041: favourite teams. A sport event names the two teams playing; a Goer
-- follows a team and gets a reminder for every match that team plays on
-- plusespot, including matches posted later.
--
-- events.teams      up to 2 team names (sport events only)
-- team_follows      who follows which team (team_key = the name, lower case)
-- follow_team       follow, and set reminders for the team's coming matches
-- unfollow_team     stop; reminders already set stay
-- teams_playing     the teams with coming matches, for the picker (public)
-- A trigger sets reminders for followers when a match goes live or its teams change.

create or replace function public.team_key(p_name text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
$$;

create or replace function public.teams_ok(p_teams text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p_teams is null or (
    cardinality(p_teams) <= 2
    and not exists (select 1 from unnest(p_teams) t where char_length(btrim(t)) < 2 or char_length(t) > 40)
    and (cardinality(p_teams) < 2 or public.team_key(p_teams[1]) <> public.team_key(p_teams[2]))
  );
$$;

alter table public.events add column if not exists teams text[];
alter table public.events drop constraint if exists teams_ok;
alter table public.events add constraint teams_ok check (public.teams_ok(teams) and (teams is null or category = 'sport'));
grant insert (teams) on public.events to authenticated;

create table if not exists public.team_follows (
  user_id uuid not null references auth.users (id) on delete cascade,
  team_key text not null check (char_length(team_key) between 2 and 40),
  team_name text not null check (char_length(team_name) between 2 and 40),
  created_at timestamptz not null default now(),
  primary key (user_id, team_key)
);
create index if not exists team_follows_team_key on public.team_follows (team_key);
alter table public.team_follows enable row level security;
revoke all on public.team_follows from anon, authenticated;
grant select on public.team_follows to authenticated;
drop policy if exists "People see their own team follows" on public.team_follows;
create policy "People see their own team follows" on public.team_follows for select to authenticated
  using ((select auth.uid()) = user_id);

-- The reminders for one person's teams, for the matches that are live and still to come.
create or replace function public.remind_team_matches(p_user_id uuid, p_team_key text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.reminders (user_id, event_id)
  select p_user_id, e.id
    from public.events e
   where e.status = 'live' and e.cancelled_at is null and e.starts_at > now()
     and exists (select 1 from unnest(e.teams) t where public.team_key(t) = p_team_key)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.remind_team_matches(uuid, text) from public, anon, authenticated;

create or replace function public.follow_team(p_name text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  key text := public.team_key(p_name);
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if char_length(key) < 2 or char_length(key) > 40 then raise exception 'bad_team' using errcode = '22023'; end if;
  if (select count(*) from public.team_follows where user_id = caller) >= 20 then raise exception 'too_many_teams' using errcode = '22023'; end if;
  insert into public.team_follows (user_id, team_key, team_name)
  values (caller, key, regexp_replace(btrim(p_name), '\s+', ' ', 'g'))
  on conflict (user_id, team_key) do nothing;
  return public.remind_team_matches(caller, key);
end;
$$;
revoke all on function public.follow_team(text) from public, anon;
grant execute on function public.follow_team(text) to authenticated;

create or replace function public.unfollow_team(p_name text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.team_follows where user_id = auth.uid() and team_key = public.team_key(p_name);
$$;
revoke all on function public.unfollow_team(text) from public, anon;
grant execute on function public.unfollow_team(text) to authenticated;

-- Every team with a coming match, most matches first: for the picker. Public.
create or replace function public.teams_playing()
returns table (team_key text, team_name text, matches bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select public.team_key(t) as team_key, min(t) as team_name, count(*) as matches
    from public.events e, unnest(e.teams) t
   where e.status = 'live' and e.cancelled_at is null and e.starts_at > now()
   group by 1
   order by 3 desc, 2
   limit 200;
$$;
revoke all on function public.teams_playing() from public;
grant execute on function public.teams_playing() to anon, authenticated;

-- A match goes live (or its teams change): remind everyone who follows either team.
create or replace function public.remind_team_followers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'live' and new.cancelled_at is null and new.teams is not null and new.starts_at > now()
     and (tg_op = 'INSERT' or old.status is distinct from new.status or old.teams is distinct from new.teams) then
    insert into public.reminders (user_id, event_id)
    select f.user_id, new.id
      from public.team_follows f
     where f.team_key in (select public.team_key(t) from unnest(new.teams) t)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists events_remind_team_followers on public.events;
create trigger events_remind_team_followers
  after insert or update of status, teams on public.events
  for each row execute function public.remind_team_followers();

-- resubmit_event takes the teams too (13th argument).
drop function if exists public.resubmit_event(uuid, text, text, timestamptz, text, text, integer, jsonb, text, numeric, timestamptz, text[]);
create or replace function public.resubmit_event(
  p_event_id uuid,
  p_title text,
  p_description text,
  p_starts_at timestamptz,
  p_venue text,
  p_category text,
  p_refund_days integer,
  p_tickets jsonb,
  p_clip_path text default null,
  p_clip_seconds numeric default null,
  p_ends_at timestamptz default null,
  p_photo_paths text[] default null,
  p_teams text[] default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  e public.events;
  item jsonb;
  n integer := 0;
  v_end timestamptz;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event_id for update;
  if not found or e.host_id <> caller then raise exception 'not_your_event' using errcode = '42501'; end if;
  if e.status <> 'rejected' then raise exception 'not_rejected' using errcode = '22023'; end if;
  if p_starts_at is null or p_starts_at <= now() then raise exception 'start_in_past' using errcode = '22023'; end if;
  -- No end given: keep the same length as before, from the new start.
  v_end := coalesce(p_ends_at, p_starts_at + (e.ends_at - e.starts_at));
  if v_end <= p_starts_at then raise exception 'end_before_start' using errcode = '22023'; end if;
  if v_end > p_starts_at + interval '31 days' then raise exception 'too_long' using errcode = '22023'; end if;
  if (p_clip_path is null) <> (p_clip_seconds is null) then raise exception 'bad_clip' using errcode = '22023'; end if;
  if p_photo_paths is not null and cardinality(p_photo_paths) > 4 then raise exception 'too_many_photos' using errcode = '22023'; end if;
  if not public.paths_in_folder(p_photo_paths, caller) then raise exception 'bad_photo' using errcode = '22023'; end if;
  if p_teams is not null and not public.teams_ok(p_teams) then raise exception 'bad_teams' using errcode = '22023'; end if;
  if p_refund_days is not null and (p_refund_days < 0 or p_refund_days > 60) then raise exception 'bad_refund_days' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_tickets, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_tickets, '[]'::jsonb)) > 10 then
    raise exception 'bad_tickets' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders o where o.event_id = e.id) then
    raise exception 'has_orders' using errcode = '22023';
  end if;

  update public.events set
    title = btrim(p_title),
    description = btrim(coalesce(p_description, '')),
    starts_at = p_starts_at,
    ends_at = v_end,
    venue = btrim(p_venue),
    category = p_category,
    refund_days = p_refund_days,
    clip_path = coalesce(p_clip_path, clip_path),
    clip_seconds = coalesce(p_clip_seconds, clip_seconds),
    photo_paths = coalesce(p_photo_paths, photo_paths),
    teams = case when p_category = 'sport' then coalesce(p_teams, teams) else null end,
    status = 'in_review',
    reviewed_at = null
  where id = e.id;

  delete from public.ticket_types where event_id = e.id;
  for item in select * from jsonb_array_elements(coalesce(p_tickets, '[]'::jsonb)) loop
    insert into public.ticket_types (event_id, name, price_cents, quantity, position)
    values (e.id, btrim(item ->> 'name'), (item ->> 'price_cents')::integer, (item ->> 'quantity')::integer, n);
    n := n + 1;
  end loop;
  return 'in_review';
end;
$$;
