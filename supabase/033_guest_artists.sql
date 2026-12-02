-- Artists without a plusespot account confirm they are playing, by link.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 032 first. Safe to run again; it does not delete data.
--
-- The Host types the artist's name and gets a private link (shown once, like
-- a door scanner link; only its fingerprint is stored). The Host sends it to
-- the artist, on WhatsApp for example. The artist opens it, with no account,
-- and taps "Yes, I'm playing" (and may correct how their name is spelled) or
-- "No". Only confirmed artists show on the event, and only while the event
-- itself shows. The link works until the event ends. Up to 20 per event.
--
-- The Host may also give the artist's email address. send-reminders then
-- emails the link (once the email service is set up: RESEND_API_KEY and
-- EMAIL_FROM). Until it is sent, the link is kept in pending_token, which no
-- app user can read; once sent, both the link and the address are cleared.

create table if not exists public.event_guest_artists (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  token_hash text not null unique,
  status text not null default 'invited' check (status in ('invited', 'confirmed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  pending_token text,
  emailed_at timestamptz
);
alter table public.event_guest_artists add column if not exists email text;
alter table public.event_guest_artists add column if not exists pending_token text;
alter table public.event_guest_artists add column if not exists emailed_at timestamptz;
create index if not exists event_guest_artists_to_email on public.event_guest_artists (created_at) where pending_token is not null;
create index if not exists event_guest_artists_event_id on public.event_guest_artists (event_id);
alter table public.event_guest_artists enable row level security;

-- The public sees confirmed names of events they can see.
drop policy if exists "Anyone sees confirmed guest artists of events they can see" on public.event_guest_artists;
create policy "Anyone sees confirmed guest artists of events they can see"
  on public.event_guest_artists for select to anon, authenticated
  using (status = 'confirmed' and exists (select 1 from public.events e where e.id = event_guest_artists.event_id));

drop policy if exists "Hosts see the guest artists of their events" on public.event_guest_artists;
create policy "Hosts see the guest artists of their events"
  on public.event_guest_artists for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_guest_artists.event_id and e.host_id = (select auth.uid())));

drop policy if exists "Admins see all guest artists" on public.event_guest_artists;
create policy "Admins see all guest artists"
  on public.event_guest_artists for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Hosts remove guest artists" on public.event_guest_artists;
create policy "Hosts remove guest artists"
  on public.event_guest_artists for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_guest_artists.event_id and e.host_id = (select auth.uid())));

-- Nobody reads the fingerprint; adding and answering go through the functions below.
revoke all on public.event_guest_artists from anon, authenticated;
grant select (id, event_id, name, status, created_at, confirmed_at, emailed_at) on public.event_guest_artists to anon, authenticated;
grant delete on public.event_guest_artists to authenticated;

create or replace function public.guest_artist_limit() returns integer
language sql immutable set search_path = '' as $$ select 20; $$;

-- The Host invites an artist by name, and by email if given. Returns the id
-- and the secret (shown once to the Host).
drop function if exists public.invite_guest_artist(uuid, text);
create or replace function public.invite_guest_artist(p_event_id uuid, p_name text, p_email text default null)
returns table (guest_id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  caller uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_id uuid;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) = 0 then raise exception 'no_name' using errcode = '22023'; end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'bad_email' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.events e
     where e.id = p_event_id and e.host_id = caller and e.cancelled_at is null
       and coalesce(e.ends_at, e.starts_at) > now()
  ) then
    raise exception 'not_your_event' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('guest_artists:' || p_event_id::text));
  if (select count(*) from public.event_guest_artists g where g.event_id = p_event_id) >= public.guest_artist_limit() then
    raise exception 'too_many' using errcode = '22023';
  end if;
  insert into public.event_guest_artists (event_id, name, token_hash, email, pending_token)
    values (p_event_id, left(btrim(p_name), 60), public.door_token_hash(v_token), v_email, case when v_email is null then null else v_token end)
    returning id into v_id;
  return query select v_id, v_token;
end;
$$;
revoke all on function public.invite_guest_artist(uuid, text, text) from public, anon;
grant execute on function public.invite_guest_artist(uuid, text, text) to authenticated;

-- What the link shows: the event, the Host, the name and the answer so far.
-- The link stops working once the event has ended or been cancelled.
create or replace function public.guest_invite_details(p_token text)
returns table (name text, status text, title text, starts_at timestamptz, ends_at timestamptz, venue text, city text, host_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
    select g.name, g.status, e.title, e.starts_at, e.ends_at, e.venue, e.city,
           coalesce((select p.full_name from public.profiles p where p.id = e.host_id), '')
      from public.event_guest_artists g
      join public.events e on e.id = g.event_id
     where g.token_hash = public.door_token_hash(p_token)
       and e.cancelled_at is null
       and coalesce(e.ends_at, e.starts_at) > now();
  if not found then raise exception 'link_closed' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.guest_invite_details(text) from public;
grant execute on function public.guest_invite_details(text) to anon, authenticated;

-- The artist answers. Yes: confirmed, with their name as they spell it.
-- No: the invite is removed (the Host sees it gone).
create or replace function public.answer_guest_invite(p_token text, p_yes boolean, p_name text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select g.id into v_id
    from public.event_guest_artists g
    join public.events e on e.id = g.event_id
   where g.token_hash = public.door_token_hash(p_token)
     and e.cancelled_at is null
     and coalesce(e.ends_at, e.starts_at) > now();
  if v_id is null then raise exception 'link_closed' using errcode = '42501'; end if;
  if p_yes then
    update public.event_guest_artists g
       set status = 'confirmed',
           confirmed_at = coalesce(g.confirmed_at, now()),
           pending_token = null,
           email = null,
           name = coalesce(nullif(left(btrim(coalesce(p_name, '')), 60), ''), g.name)
     where g.id = v_id;
  else
    delete from public.event_guest_artists g where g.id = v_id;
  end if;
end;
$$;
revoke all on function public.answer_guest_invite(text, boolean, text) from public;
grant execute on function public.answer_guest_invite(text, boolean, text) to anon, authenticated;
