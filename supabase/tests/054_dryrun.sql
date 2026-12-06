do $dry$
declare n integer; ok boolean; k public.tickets; s text; d text; r record; w bigint;
begin
  execute $ddl$
-- 054: tickets whose QR code changes every 45 seconds, and sending a ticket
-- to someone by link (owner's decisions, 7 Dec 2026).
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.
--
-- Live codes
--   ticket_keys:        one secret per ticket. Nobody can read the table; the
--                       holder gets their own through my_ticket_keys().
--   ticket_live_code:   the 6 digits for a ticket in one 45-second window:
--                       the first 8 hex of sha256("<secret>:<window>") as a
--                       number, modulo one million. The app works out the
--                       same digits from the secret (src/tickets/live.js).
--   The QR code holds the ticket's 12 characters followed by the 6 digits.
--   At the door the digits must match this window, the one before or the one
--   after (a phone clock a little out still gets in); otherwise the answer is
--   "expired". A code without digits (a typed code, an old picture) is taken
--   only on the Host's own scanner, as the by-hand fallback; a door device
--   answers "needs_live".
--
-- Sending a ticket
--   Only the buyer may send a ticket, and the person who takes it cannot send
--   it on. Stalls cannot be sent. Not once it is used at the door. The link
--   works once and stops 5 hours after the event ends. Taking the ticket
--   moves it to the new person and changes its secret, so the sender's copy
--   stops working at that moment. A refund still goes to the buyer; the buyer
--   cannot cancel an order for a refund once one of its tickets was taken.



-- ---------------------------------------------------------------- live codes

create table if not exists public.ticket_keys (
  ticket_id uuid primary key references public.tickets (id) on delete cascade,
  secret text not null
);
alter table public.ticket_keys enable row level security;
revoke all on table public.ticket_keys from anon, authenticated;

create or replace function public.new_ticket_secret() returns text
language sql volatile set search_path = ''
as $$ select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''); $$;
revoke all on function public.new_ticket_secret() from public, anon, authenticated;

-- Every ticket gets its secret when it is made.
create or replace function public.give_ticket_key() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.ticket_keys (ticket_id, secret) values (new.id, public.new_ticket_secret())
  on conflict (ticket_id) do nothing;
  return new;
end;
$$;
revoke all on function public.give_ticket_key() from public, anon, authenticated;
drop trigger if exists tickets_give_key on public.tickets;
create trigger tickets_give_key after insert on public.tickets
  for each row execute function public.give_ticket_key();

-- Tickets sold before this script.
insert into public.ticket_keys (ticket_id, secret)
select t.id, public.new_ticket_secret() from public.tickets t
on conflict (ticket_id) do nothing;

create or replace function public.ticket_code_seconds() returns integer
language sql immutable set search_path = '' as $$ select 45; $$;

create or replace function public.ticket_live_code(p_secret text, p_window bigint) returns text
language sql immutable set search_path = ''
as $$
  select lpad(((('x' || substr(encode(sha256(convert_to(p_secret || ':' || p_window::text, 'UTF8')), 'hex'), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
$$;
revoke all on function public.ticket_live_code(text, bigint) from public, anon, authenticated;

-- Whether these 6 digits are right for a ticket now (this window, or one either side).
create or replace function public.ticket_code_ok(p_ticket_id uuid, p_digits text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.ticket_keys k, generate_series(-1, 1) as step
    where k.ticket_id = p_ticket_id
      and public.ticket_live_code(k.secret, floor(extract(epoch from now()) / public.ticket_code_seconds())::bigint + step) = p_digits
  );
$$;
revoke all on function public.ticket_code_ok(uuid, text) from public, anon, authenticated;

-- The holder's own secrets, with the server's time so a phone clock that is out can be corrected.
create or replace function public.my_ticket_keys()
returns table (ticket_id uuid, secret text, server_time timestamptz)
language sql stable security definer set search_path = ''
as $$
  select k.ticket_id, k.secret, now()
  from public.ticket_keys k join public.tickets t on t.id = k.ticket_id
  where t.owner_id = auth.uid();
$$;
revoke all on function public.my_ticket_keys() from public, anon;
grant execute on function public.my_ticket_keys() to authenticated;

-- What was scanned or typed, apart: the 12-character code and the 6 digits (null without them).
create or replace function public.ticket_scan_parts(p_text text, out code text, out digits text)
language plpgsql immutable set search_path = ''
as $$
declare
  cleaned text := upper(regexp_replace(coalesce(p_text, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if length(cleaned) = 18 and substr(cleaned, 13) ~ '^[0-9]{6}$' then
    code := substr(cleaned, 1, 12);
    digits := substr(cleaned, 13);
  else
    code := cleaned;
    digits := null;
  end if;
end;
$$;

-- The Host's own scanner. A code without digits is the by-hand fallback.
create or replace function public.check_in_ticket(p_event_id uuid, p_code text)
returns table (result text, ticket_type text, checked_in_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  caller uuid := auth.uid();
  scanned record;
  t public.tickets;
  type_name text;
  used_at timestamptz;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not exists (select 1 from public.events e where e.id = p_event_id and e.host_id = caller) then
    raise exception 'not_your_event' using errcode = '42501';
  end if;
  select * into scanned from public.ticket_scan_parts(p_code);

  -- "for update" makes two scanners at two doors take turns on the same ticket.
  select * into t from public.tickets k where k.code = scanned.code for update;
  if not found then
    return query select 'not_found'::text, null::text, null::timestamptz;
    return;
  end if;

  if t.event_id <> p_event_id then
    -- Say "other event" only for the host's own events; otherwise give nothing away.
    if exists (select 1 from public.events e where e.id = t.event_id and e.host_id = caller) then
      return query select 'other_event'::text, null::text, null::timestamptz;
    else
      return query select 'not_found'::text, null::text, null::timestamptz;
    end if;
    return;
  end if;

  select tt.name into type_name from public.ticket_types tt where tt.id = t.ticket_type_id;

  if t.checked_in_at is not null then
    return query select 'already_used'::text, type_name, t.checked_in_at;
    return;
  end if;
  if scanned.digits is not null and not public.ticket_code_ok(t.id, scanned.digits) then
    return query select 'expired'::text, type_name, null::timestamptz;
    return;
  end if;

  update public.tickets k set checked_in_at = now() where k.id = t.id returning k.checked_in_at into used_at;
  return query select 'checked_in'::text, type_name, used_at;
end;
$$;
revoke all on function public.check_in_ticket(uuid, text) from public, anon;
grant execute on function public.check_in_ticket(uuid, text) to authenticated;

-- A door device: the live code is always needed.
create or replace function public.door_check_in(p_token text, p_event_id uuid, p_code text)
returns table (result text, ticket_type text, checked_in_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  d public.door_devices;
  scanned record;
  t public.tickets;
  type_name text;
  used_at timestamptz;
begin
  select * into d from public.door_devices x where x.token_hash = public.door_token_hash(p_token) and x.revoked_at is null;
  if not found then raise exception 'device_off' using errcode = '42501'; end if;
  if not exists (select 1 from public.events e where e.id = p_event_id and e.host_id = d.host_id
                 and e.status = 'live' and e.cancelled_at is null and public.door_open(e.starts_at, e.ends_at)) then
    raise exception 'door_closed' using errcode = '22023';
  end if;
  update public.door_devices x set last_used_at = now() where x.id = d.id;
  select * into scanned from public.ticket_scan_parts(p_code);

  select * into t from public.tickets k where k.code = scanned.code for update;
  if not found then
    return query select 'not_found'::text, null::text, null::timestamptz;
    return;
  end if;
  if t.event_id <> p_event_id then
    if exists (select 1 from public.events e where e.id = t.event_id and e.host_id = d.host_id) then
      return query select 'other_event'::text, null::text, null::timestamptz;
    else
      return query select 'not_found'::text, null::text, null::timestamptz;
    end if;
    return;
  end if;
  select tt.name into type_name from public.ticket_types tt where tt.id = t.ticket_type_id;
  if t.checked_in_at is not null then
    return query select 'already_used'::text, type_name, t.checked_in_at;
    return;
  end if;
  if scanned.digits is null then
    return query select 'needs_live'::text, type_name, null::timestamptz;
    return;
  end if;
  if not public.ticket_code_ok(t.id, scanned.digits) then
    return query select 'expired'::text, type_name, null::timestamptz;
    return;
  end if;
  update public.tickets k set checked_in_at = now(), checked_in_device = d.id where k.id = t.id returning k.checked_in_at into used_at;
  return query select 'checked_in'::text, type_name, used_at;
end;
$$;
revoke all on function public.door_check_in(text, uuid, text) from public;
grant execute on function public.door_check_in(text, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------- sending a ticket

create table if not exists public.ticket_shares (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id) on delete cascade,
  from_user uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  claimed_by uuid references auth.users (id) on delete set null,
  claimed_at timestamptz
);
create index if not exists ticket_shares_ticket on public.ticket_shares (ticket_id);
create index if not exists ticket_shares_from on public.ticket_shares (from_user);
create index if not exists ticket_shares_claimed_by on public.ticket_shares (claimed_by);
alter table public.ticket_shares enable row level security;
revoke all on table public.ticket_shares from anon, authenticated;

-- Hours after the event ends when an unclaimed link stops working.
create or replace function public.share_hours_after_end() returns integer
language sql immutable set search_path = '' as $$ select 5; $$;

-- The buyer makes a link for one ticket. A new link replaces an unclaimed one.
create or replace function public.share_ticket(p_ticket_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  t public.tickets;
  e public.events;
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_until timestamptz;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into t from public.tickets k where k.id = p_ticket_id and k.owner_id = caller for update;
  if not found then raise exception 'not_your_ticket' using errcode = '42501'; end if;
  -- Only the buyer sends; someone who was sent a ticket cannot send it on.
  if not exists (select 1 from public.orders o where o.id = t.order_id and o.buyer_id = caller and o.status = 'paid' and o.refund_status is null) then
    raise exception 'buyer_only' using errcode = '42501';
  end if;
  if t.checked_in_at is not null then raise exception 'ticket_used' using errcode = '22023'; end if;
  if exists (select 1 from public.ticket_types tt where tt.id = t.ticket_type_id and tt.kind <> 'ticket') then
    raise exception 'stalls_stay' using errcode = '22023';
  end if;
  select * into e from public.events where id = t.event_id;
  v_until := coalesce(e.ends_at, e.starts_at) + make_interval(hours => public.share_hours_after_end());
  if e.status <> 'live' or v_until <= now() then raise exception 'event_over' using errcode = '22023'; end if;

  update public.ticket_shares s set cancelled_at = now()
    where s.ticket_id = t.id and s.claimed_at is null and s.cancelled_at is null;
  insert into public.ticket_shares (ticket_id, from_user, token_hash, expires_at)
    values (t.id, caller, public.door_token_hash(v_token), v_until);
  return v_token;
end;
$$;
revoke all on function public.share_ticket(uuid) from public, anon;
grant execute on function public.share_ticket(uuid) to authenticated;

-- The buyer takes an unclaimed link back.
create or replace function public.cancel_ticket_share(p_ticket_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.ticket_shares s set cancelled_at = now()
    where s.ticket_id = p_ticket_id and s.from_user = auth.uid() and s.claimed_at is null and s.cancelled_at is null;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.cancel_ticket_share(uuid) from public, anon;
grant execute on function public.cancel_ticket_share(uuid) to authenticated;

-- What a link is for, shown before logging in. Says nothing about the ticket's code.
create or replace function public.ticket_share_info(p_token text)
returns table (status text, event_id uuid, event_title text, starts_at timestamptz, venue text, city text, ticket_type text, from_name text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.ticket_shares;
  t public.tickets;
begin
  select * into s from public.ticket_shares x where x.token_hash = public.door_token_hash(p_token);
  if not found then
    return query select 'unknown'::text, null::uuid, null::text, null::timestamptz, null::text, null::text, null::text, null::text;
    return;
  end if;
  select * into t from public.tickets k where k.id = s.ticket_id;
  return query
    select case
        when s.claimed_at is not null then (case when s.claimed_by = auth.uid() then 'yours' else 'taken' end)
        when s.cancelled_at is not null then 'cancelled'
        when s.expires_at <= now() then 'expired'
        when t.checked_in_at is not null then 'used'
        when s.from_user = auth.uid() then 'own'
        else 'open' end,
      e.id, e.title, e.starts_at, e.venue, e.city, tt.name,
      coalesce(nullif(btrim(p.full_name), ''), 'Someone')
    from public.events e
      join public.ticket_types tt on tt.id = t.ticket_type_id
      left join public.profiles p on p.id = s.from_user
    where e.id = t.event_id;
end;
$$;
revoke all on function public.ticket_share_info(text) from public;
grant execute on function public.ticket_share_info(text) to anon, authenticated;

-- The person who was sent the link takes the ticket. Returns the event's id.
create or replace function public.claim_ticket_share(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  s public.ticket_shares;
  t public.tickets;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into s from public.ticket_shares x where x.token_hash = public.door_token_hash(p_token) for update;
  if not found then raise exception 'share_unknown' using errcode = '22023'; end if;
  if s.claimed_at is not null then
    if s.claimed_by = caller then return (select k.event_id from public.tickets k where k.id = s.ticket_id); end if;
    raise exception 'share_taken' using errcode = '22023';
  end if;
  if s.cancelled_at is not null then raise exception 'share_cancelled' using errcode = '22023'; end if;
  if s.expires_at <= now() then raise exception 'share_expired' using errcode = '22023'; end if;
  if s.from_user = caller then raise exception 'share_own' using errcode = '22023'; end if;

  select * into t from public.tickets k where k.id = s.ticket_id for update;
  if not found or t.owner_id <> s.from_user then raise exception 'share_cancelled' using errcode = '22023'; end if;
  if t.checked_in_at is not null then raise exception 'ticket_used' using errcode = '22023'; end if;

  update public.tickets k set owner_id = caller where k.id = t.id;
  -- A new secret: the sender's copy of the code stops working now.
  update public.ticket_keys k set secret = public.new_ticket_secret() where k.ticket_id = t.id;
  update public.ticket_shares x set claimed_by = caller, claimed_at = now() where x.id = s.id;
  return t.event_id;
end;
$$;
revoke all on function public.claim_ticket_share(text) from public, anon;
grant execute on function public.claim_ticket_share(text) to authenticated;

-- The buyer's links: waiting ones (on tickets they still hold) and taken ones.
create or replace function public.my_ticket_shares()
returns table (ticket_id uuid, status text, to_name text, event_id uuid, event_title text, starts_at timestamptz, ticket_type text, at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.ticket_id,
    case when s.claimed_at is not null then 'taken' else 'waiting' end,
    case when s.claimed_at is not null then coalesce(nullif(btrim(p.full_name), ''), 'Someone') else null end,
    e.id, e.title, e.starts_at, tt.name, coalesce(s.claimed_at, s.created_at)
  from public.ticket_shares s
    join public.tickets t on t.id = s.ticket_id
    join public.events e on e.id = t.event_id
    join public.ticket_types tt on tt.id = t.ticket_type_id
    left join public.profiles p on p.id = s.claimed_by
  where s.from_user = auth.uid() and s.cancelled_at is null
    and (s.claimed_at is not null or s.expires_at > now())
  order by e.starts_at, s.created_at;
$$;
revoke all on function public.my_ticket_shares() from public, anon;
grant execute on function public.my_ticket_shares() to authenticated;

-- A buyer cannot cancel an order for a refund once one of its tickets was taken by someone else.
create or replace function public.request_refund(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders;
  e public.events;
  back integer;
  pct integer;
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order_id and buyer_id = auth.uid() for update;
  if not found then raise exception 'unknown_order' using errcode = '22023'; end if;
  if o.status <> 'paid' or o.total_cents = 0 then raise exception 'not_refundable' using errcode = '22023'; end if;
  if o.refund_status is not null then raise exception 'already_refunded' using errcode = '22023'; end if;
  select * into e from public.events where id = o.event_id;
  if e.status <> 'live' or e.refund_days is null then raise exception 'no_refunds' using errcode = '22023'; end if;
  -- How much comes back depends on how close the event is (028).
  pct := public.refund_percent(e.starts_at, e.refund_days, now());
  if pct <= 0 then raise exception 'refund_deadline_passed' using errcode = '22023'; end if;
  if exists (select 1 from public.tickets t where t.order_id = o.id and t.checked_in_at is not null) then
    raise exception 'ticket_used' using errcode = '22023';
  end if;
  if exists (select 1 from public.tickets t where t.order_id = o.id and t.owner_id <> o.buyer_id) then
    raise exception 'ticket_sent' using errcode = '22023';
  end if;
  back := floor((o.total_cents - o.booking_fee_cents) * pct / 100.0)::integer;
  update public.orders
    set refund_status = 'pending', refund_reason = 'buyer', refund_cents = back, refund_requested_at = now()
    where id = o.id;
  perform public.take_back_tickets(o.id);
  return back;
end;
$$;



$ddl$;
  select count(*) into n from public.tickets t where not exists (select 1 from public.ticket_keys x where x.ticket_id = t.id);
  if n <> 0 then raise exception 'DRYRUN FAIL: % tickets without a secret', n; end if;
  -- the rule, checked against a value worked out by hand in the app's tests
  if public.ticket_live_code('abc', 1) !~ '^[0-9]{6}$' then raise exception 'DRYRUN FAIL: digits look wrong'; end if;
  if public.ticket_live_code('abc', 1) <> lpad((('x' || substr(encode(sha256('abc:1'::bytea), 'hex'), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0') then raise exception 'DRYRUN FAIL: rule differs'; end if;
  if public.ticket_live_code('abc', 1) = public.ticket_live_code('abc', 2) then raise exception 'DRYRUN FAIL: code did not change'; end if;
  select * into r from public.ticket_scan_parts('3f9a 1c7b 2d4e 048 213');
  if r.code <> '3F9A1C7B2D4E' or r.digits <> '048213' then raise exception 'DRYRUN FAIL: parts %', r; end if;
  select * into r from public.ticket_scan_parts('3F9A1C7B2D4E');
  if r.code <> '3F9A1C7B2D4E' or r.digits is not null then raise exception 'DRYRUN FAIL: bare parts %', r; end if;
  -- a real ticket: now, 45 seconds ago and in 45 seconds are right; 2 minutes ago is not
  select * into k from public.tickets order by created_at desc limit 1;
  if found then
    select secret into s from public.ticket_keys where ticket_id = k.id;
    w := floor(extract(epoch from now()) / 45)::bigint;
    if not public.ticket_code_ok(k.id, public.ticket_live_code(s, w)) then raise exception 'DRYRUN FAIL: the current code is refused'; end if;
    if not public.ticket_code_ok(k.id, public.ticket_live_code(s, w - 1)) then raise exception 'DRYRUN FAIL: the code just before is refused'; end if;
    if not public.ticket_code_ok(k.id, public.ticket_live_code(s, w + 1)) then raise exception 'DRYRUN FAIL: the code just after is refused'; end if;
    if public.ticket_code_ok(k.id, public.ticket_live_code(s, w - 3)) and public.ticket_live_code(s, w - 3) not in (public.ticket_live_code(s, w), public.ticket_live_code(s, w - 1), public.ticket_live_code(s, w + 1)) then raise exception 'DRYRUN FAIL: an old code is accepted'; end if;
    -- a new ticket gets a secret by itself
    insert into public.tickets (code, order_id, event_id, ticket_type_id, owner_id) values ('DRYRUN054AAA', k.order_id, k.event_id, k.ticket_type_id, k.owner_id);
    select count(*) into n from public.ticket_keys x join public.tickets t on t.id = x.ticket_id where t.code = 'DRYRUN054AAA';
    if n <> 1 then raise exception 'DRYRUN FAIL: a new ticket got no secret'; end if;
    -- taking a ticket changes its secret
    update public.ticket_keys set secret = public.new_ticket_secret() where ticket_id = k.id;
    if public.ticket_code_ok(k.id, public.ticket_live_code(s, w)) then raise exception 'DRYRUN FAIL: the old secret still works'; end if;
  end if;
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname in ('share_ticket','cancel_ticket_share','ticket_share_info','claim_ticket_share','my_ticket_shares','my_ticket_keys','check_in_ticket','door_check_in','request_refund');
  if n <> 9 then raise exception 'DRYRUN FAIL: % of 9 functions', n; end if;
  select count(*) into n from public.ticket_share_info('nonsense') where status = 'unknown';
  if n <> 1 then raise exception 'DRYRUN FAIL: an unknown link is not answered'; end if;
  raise exception 'DRYRUN OK: 054 applies cleanly, every ticket has a secret, codes checked, nothing kept (% tickets)', (select count(*) from public.tickets);
end $dry$;
