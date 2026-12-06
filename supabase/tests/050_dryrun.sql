do $dry$
declare ev uuid; h uuid; s uuid; other uuid; stall uuid; app uuid; app2 uuid; ord uuid; tk uuid; n integer; m integer; st text; notes text := '';
begin
  execute $ddl$
-- 050: stalls for sellers at an event.
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.
--
-- A Host can say "Sellers wanted" on an event and set the price of a stall,
-- how many there are and how many people one stall lets in. People who are
-- registered as sellers (a switch on their profile) apply; the Host answers;
-- an approved seller then has 48 hours to pay. A paid stall is a ticket like
-- any other: QR code, door scanning, refunds and payouts all work as they do
-- for tickets.
--
-- Who sees what:
--   stalls on offer      sellers (and the event's Host), never Goers
--   who applied          the Host of that event, and each seller their own
--   a seller's number    only Hosts they applied to
--
-- Money: the seller pays exactly the Host's price (no booking fee). plusespot
-- keeps its usual 5% of the Host's share, which also pays the card costs.

-- ---------------------------------------------------------------------------
-- Sellers: an addition to any profile.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists also_seller boolean not null default false;
alter table public.profiles add column if not exists seller_name text check (seller_name is null or char_length(seller_name) between 2 and 60);
alter table public.profiles add column if not exists seller_goods text check (seller_goods is null or char_length(seller_goods) between 2 and 200);
alter table public.profiles add column if not exists seller_phone text check (seller_phone is null or seller_phone ~ '^\+?[0-9]{9,15}$');

create or replace function public.is_seller()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p.also_seller from public.profiles p where p.id = auth.uid()), false); $$;
revoke all on function public.is_seller() from public, anon;
grant execute on function public.is_seller() to authenticated;

-- Switch selling on (with the three details) or off.
create or replace function public.save_seller(p_on boolean, p_name text, p_goods text, p_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_goods text := nullif(btrim(coalesce(p_goods, '')), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s()-]', '', 'g'), '');
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not coalesce(p_on, false) then
    update public.profiles set also_seller = false where id = caller;
    return;
  end if;
  if v_name is null or char_length(v_name) not between 2 and 60 then raise exception 'bad_seller_name' using errcode = '22023'; end if;
  if v_goods is null or char_length(v_goods) not between 2 and 200 then raise exception 'bad_seller_goods' using errcode = '22023'; end if;
  if v_phone is null or v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'bad_seller_phone' using errcode = '22023'; end if;
  update public.profiles set also_seller = true, seller_name = v_name, seller_goods = v_goods, seller_phone = v_phone where id = caller;
end;
$$;
revoke all on function public.save_seller(boolean, text, text, text) from public, anon;
grant execute on function public.save_seller(boolean, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A stall is a kind of ticket type: at most one per event.
-- ---------------------------------------------------------------------------
alter table public.ticket_types add column if not exists kind text not null default 'ticket' check (kind in ('ticket', 'stall'));
alter table public.ticket_types add column if not exists admits smallint not null default 1 check (admits between 1 and 20);
alter table public.ticket_types add column if not exists wanted text check (wanted is null or char_length(wanted) <= 200);
alter table public.ticket_types add column if not exists closed_at timestamptz;
create unique index if not exists ticket_types_one_stall on public.ticket_types (event_id) where kind = 'stall';
-- (The app can still only insert name, price, quantity and position, so a
-- ticket type added from the app is always kind 'ticket'.)

-- A stall order may hold any number of stalls; tickets stay at most 10 (checked in start_order).
alter table public.order_items drop constraint if exists order_items_quantity_check;
alter table public.order_items add constraint order_items_quantity_check check (quantity between 1 and 100000);

-- Goers and visitors see only tickets.
drop policy if exists "Anyone can see tickets of live events" on public.ticket_types;
create policy "Anyone can see tickets of live events"
  on public.ticket_types for select to anon, authenticated
  using (kind = 'ticket' and exists (select 1 from public.events e where e.id = event_id and e.status = 'live'));

-- Someone who ordered a stall can read its name on their order and ticket.
drop policy if exists "Sellers see the stalls they ordered" on public.ticket_types;
create policy "Sellers see the stalls they ordered"
  on public.ticket_types for select to authenticated
  using (kind = 'stall' and exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.ticket_type_id = ticket_types.id and o.buyer_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Applications.
-- ---------------------------------------------------------------------------
create table if not exists public.stall_applications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types (id) on delete cascade,
  seller_id uuid not null references auth.users (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 100000),
  goods text not null check (char_length(goods) between 2 and 200),
  seller_name text not null,
  seller_phone text not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined', 'withdrawn', 'paid')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  pay_by timestamptz,
  paid_at timestamptz,
  order_id uuid references public.orders (id) on delete set null
);
create index if not exists stall_applications_event on public.stall_applications (event_id);
create index if not exists stall_applications_seller on public.stall_applications (seller_id);
create index if not exists stall_applications_type on public.stall_applications (ticket_type_id);
create index if not exists stall_applications_order on public.stall_applications (order_id) where order_id is not null;

alter table public.stall_applications enable row level security;

drop policy if exists "Sellers see their own applications" on public.stall_applications;
create policy "Sellers see their own applications"
  on public.stall_applications for select to authenticated
  using ((select auth.uid()) = seller_id);

drop policy if exists "Hosts see applications to their events" on public.stall_applications;
create policy "Hosts see applications to their events"
  on public.stall_applications for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.host_id = (select auth.uid())));

revoke all on public.stall_applications from anon, authenticated;
grant select on public.stall_applications to authenticated;

-- How long an approved seller has to pay.
create or replace function public.stall_pay_hours()
returns integer language sql immutable set search_path = '' as $$ select 48; $$;

-- Stalls spoken for: paid ones, and approved ones still inside their time to pay.
create or replace function public.stalls_taken(p_type_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select t.sold from public.ticket_types t where t.id = p_type_id), 0)
       + coalesce((select sum(a.quantity)::integer from public.stall_applications a
                   where a.ticket_type_id = p_type_id and a.status = 'approved' and a.pay_by > now()), 0);
$$;
revoke all on function public.stalls_taken(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The Host switches stalls on or off and sets the details.
-- ---------------------------------------------------------------------------
create or replace function public.save_event_stalls(p_event_id uuid, p_on boolean, p_price_cents integer, p_quantity integer, p_admits integer, p_wanted text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  e public.events;
  tt public.ticket_types;
  v_wanted text := nullif(btrim(coalesce(p_wanted, '')), '');
  v_name text;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into e from public.events x where x.id = p_event_id for update;
  if not found or e.host_id <> caller then raise exception 'not_your_event' using errcode = '42501'; end if;
  if e.ends_at <= now() or e.cancelled_at is not null then raise exception 'event_over' using errcode = '22023'; end if;
  select * into tt from public.ticket_types t where t.event_id = p_event_id and t.kind = 'stall' for update;

  if not coalesce(p_on, false) then
    if not found then return; end if;
    if exists (select 1 from public.stall_applications a where a.ticket_type_id = tt.id) then
      -- Applications exist: keep them, take no new ones.
      update public.ticket_types set closed_at = coalesce(closed_at, now()) where id = tt.id;
    else
      delete from public.ticket_types where id = tt.id;
    end if;
    return;
  end if;

  if p_price_cents is null or p_price_cents < 0 or p_price_cents > 10000000 then raise exception 'bad_stall_price' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then raise exception 'bad_stall_quantity' using errcode = '22023'; end if;
  if p_admits is null or p_admits < 1 or p_admits > 20 then raise exception 'bad_stall_admits' using errcode = '22023'; end if;
  if v_wanted is not null and char_length(v_wanted) > 200 then raise exception 'bad_stall_wanted' using errcode = '22023'; end if;
  v_name := case when p_admits = 1 then 'Stall · lets in 1 person' else 'Stall · lets in ' || p_admits || ' people' end;

  if tt.id is null then
    insert into public.ticket_types (event_id, name, price_cents, quantity, position, kind, admits, wanted)
    values (p_event_id, v_name, p_price_cents, p_quantity, 100, 'stall', p_admits, v_wanted);
  else
    if p_quantity < public.stalls_taken(tt.id) then raise exception 'stalls_already_taken' using errcode = '22023'; end if;
    update public.ticket_types
      set name = v_name, price_cents = p_price_cents, quantity = p_quantity, admits = p_admits, wanted = v_wanted, closed_at = null
      where id = tt.id;
  end if;
end;
$$;
revoke all on function public.save_event_stalls(uuid, boolean, integer, integer, integer, text) from public, anon;
grant execute on function public.save_event_stalls(uuid, boolean, integer, integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- What a seller (or the Host) sees about an event's stalls.
-- ---------------------------------------------------------------------------
create or replace function public.stall_offer(p_event_id uuid)
returns table (ticket_type_id uuid, price_cents integer, quantity integer, taken integer, admits integer, wanted text, open boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  host boolean;
begin
  if caller is null then return; end if;
  host := exists (select 1 from public.events e where e.id = p_event_id and e.host_id = caller);
  if not host and not public.is_seller() then return; end if;
  return query
    select t.id, t.price_cents, t.quantity, public.stalls_taken(t.id), t.admits::integer, t.wanted,
           (t.closed_at is null and e.status = 'live' and e.ends_at > now())
    from public.ticket_types t join public.events e on e.id = t.event_id
    where t.event_id = p_event_id and t.kind = 'stall' and (host or e.status = 'live');
end;
$$;
revoke all on function public.stall_offer(uuid) from public, anon;
grant execute on function public.stall_offer(uuid) to authenticated;

-- Events that want sellers now, soonest first (for sellers only).
create or replace function public.events_wanting_sellers()
returns table (event_id uuid, title text, starts_at timestamptz, venue text, city text, host_name text, price_cents integer, quantity integer, taken integer, admits integer, wanted text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_seller() then return; end if;
  return query
    select e.id, e.title, e.starts_at, e.venue, e.city, e.host_name, t.price_cents, t.quantity, public.stalls_taken(t.id), t.admits::integer, t.wanted
    from public.ticket_types t join public.events e on e.id = t.event_id
    where t.kind = 'stall' and t.closed_at is null and e.status = 'live' and e.ends_at > now() and e.host_id <> auth.uid()
    order by e.starts_at
    limit 100;
end;
$$;
revoke all on function public.events_wanting_sellers() from public, anon;
grant execute on function public.events_wanting_sellers() to authenticated;

-- ---------------------------------------------------------------------------
-- A seller applies, or takes an application back.
-- ---------------------------------------------------------------------------
create or replace function public.apply_for_stall(p_event_id uuid, p_quantity integer, p_goods text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  me public.profiles;
  e public.events;
  tt public.ticket_types;
  v_goods text := nullif(btrim(coalesce(p_goods, '')), '');
  new_id uuid;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into me from public.profiles p where p.id = caller;
  if not found or not me.also_seller or me.seller_name is null or me.seller_phone is null then raise exception 'not_a_seller' using errcode = '42501'; end if;
  select * into e from public.events x where x.id = p_event_id;
  if not found or e.status <> 'live' or e.ends_at <= now() then raise exception 'event_not_on_sale' using errcode = '22023'; end if;
  if e.host_id = caller then raise exception 'own_event' using errcode = '42501'; end if;
  select * into tt from public.ticket_types t where t.event_id = p_event_id and t.kind = 'stall' for update;
  if not found or tt.closed_at is not null then raise exception 'no_stalls' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'bad_quantity' using errcode = '22023'; end if;
  if p_quantity > tt.quantity - public.stalls_taken(tt.id) then raise exception 'stalls_full' using errcode = '22023'; end if;
  if v_goods is null or char_length(v_goods) not between 2 and 200 then raise exception 'bad_seller_goods' using errcode = '22023'; end if;
  insert into public.stall_applications (event_id, ticket_type_id, seller_id, quantity, goods, seller_name, seller_phone, unit_price_cents)
  values (p_event_id, tt.id, caller, p_quantity, v_goods, me.seller_name, me.seller_phone, tt.price_cents)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.apply_for_stall(uuid, integer, text) from public, anon;
grant execute on function public.apply_for_stall(uuid, integer, text) to authenticated;

create or replace function public.withdraw_stall(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stall_applications set status = 'withdrawn', decided_at = coalesce(decided_at, now())
    where id = p_application_id and seller_id = auth.uid() and status in ('waiting', 'approved');
  if not found then raise exception 'not_your_application' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.withdraw_stall(uuid) from public, anon;
grant execute on function public.withdraw_stall(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The Host answers.
-- ---------------------------------------------------------------------------
create or replace function public.answer_stall(p_application_id uuid, p_yes boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  a public.stall_applications;
  e public.events;
  tt public.ticket_types;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into a from public.stall_applications x where x.id = p_application_id for update;
  if not found then raise exception 'not_your_event' using errcode = '42501'; end if;
  select * into e from public.events x where x.id = a.event_id;
  if e.host_id <> caller then raise exception 'not_your_event' using errcode = '42501'; end if;
  if a.status <> 'waiting' then raise exception 'already_answered' using errcode = '22023'; end if;
  if not coalesce(p_yes, false) then
    update public.stall_applications set status = 'declined', decided_at = now() where id = a.id;
    return;
  end if;
  if e.status <> 'live' or e.ends_at <= now() then raise exception 'event_not_on_sale' using errcode = '22023'; end if;
  select * into tt from public.ticket_types t where t.id = a.ticket_type_id for update;
  if a.quantity > tt.quantity - public.stalls_taken(tt.id) then raise exception 'stalls_full' using errcode = '22023'; end if;
  update public.stall_applications
    set status = 'approved', decided_at = now(),
        pay_by = least(now() + make_interval(hours => public.stall_pay_hours()), e.ends_at)
    where id = a.id;
end;
$$;
revoke all on function public.answer_stall(uuid, boolean) from public, anon;
grant execute on function public.answer_stall(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Paying: start_order (046) learns about stalls.
--   * a stall can be ordered only against the buyer's own approved application,
--     for exactly the number approved, inside the time to pay, at the price
--     that stood when they applied;
--   * no booking fee on stalls; the 90% sales limit and the 10-ticket limit
--     apply to tickets only.
-- ---------------------------------------------------------------------------
create or replace function public.start_order(p_event_id uuid, p_items jsonb)
returns table (order_id uuid, total_cents integer, status text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  buyer uuid := auth.uid();
  item jsonb;
  tt public.ticket_types;
  app public.stall_applications;
  wanted integer;
  held integer;
  total integer := 0;
  ticket_total integer := 0;
  count_all integer := 0;
  new_order uuid;
begin
  if buyer is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_tickets_chosen' using errcode = '22023';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event_id and e.status = 'live' and e.ends_at > now()) then
    raise exception 'event_not_on_sale' using errcode = '22023';
  end if;
  -- A Host does not buy tickets to their own event (046).
  if exists (select 1 from public.events e where e.id = p_event_id and e.host_id = buyer) then
    raise exception 'own_event' using errcode = '42501';
  end if;

  -- A buyer who starts again lets go of their own unfinished checkouts for this
  -- event, so an abandoned payment page never blocks them (D-009). If one of
  -- those is paid after all, fulfill_order still honours it.
  update public.orders o set status = 'failed'
    where o.buyer_id = buyer and o.event_id = p_event_id and o.status = 'pending';

  insert into public.orders (buyer_id, event_id, status, total_cents) values (buyer, p_event_id, 'pending', 0)
  returning id into new_order;

  for item in select * from jsonb_array_elements(p_items) loop
    wanted := (item ->> 'quantity')::integer;
    select * into tt from public.ticket_types t where t.id = (item ->> 'ticket_type_id')::uuid and t.event_id = p_event_id for update;
    if not found then raise exception 'unknown_ticket_type' using errcode = '22023'; end if;

    if tt.kind = 'stall' then
      if wanted is null or wanted < 1 then raise exception 'bad_quantity' using errcode = '22023'; end if;
      select * into app from public.stall_applications a
        where a.ticket_type_id = tt.id and a.seller_id = buyer and a.status = 'approved' and a.pay_by > now() and a.quantity = wanted
        order by a.decided_at limit 1 for update;
      if not found then raise exception 'stall_not_approved' using errcode = '42501'; end if;
      update public.stall_applications set order_id = new_order where id = app.id;
      insert into public.order_items (order_id, ticket_type_id, quantity, unit_price_cents) values (new_order, tt.id, wanted, app.unit_price_cents);
      total := total + wanted * app.unit_price_cents;
    else
      if wanted is null or wanted < 1 or wanted > 10 then raise exception 'bad_quantity' using errcode = '22023'; end if;
      select coalesce(sum(oi.quantity), 0) into held
        from public.order_items oi join public.orders o on o.id = oi.order_id
        where oi.ticket_type_id = tt.id and o.status = 'pending' and o.created_at > now() - interval '30 minutes' and o.id <> new_order;
      -- Sales stop at 90% of each ticket type (public.sellable_tickets).
      if public.sellable_tickets(tt.quantity) - tt.sold < wanted then raise exception 'sold_out' using errcode = '22023'; end if;
      -- The rest are being paid for by other people right now; they come back if those payments are not finished.
      if public.sellable_tickets(tt.quantity) - tt.sold - held < wanted then raise exception 'tickets_held' using errcode = '22023'; end if;
      insert into public.order_items (order_id, ticket_type_id, quantity, unit_price_cents) values (new_order, tt.id, wanted, tt.price_cents);
      total := total + wanted * tt.price_cents;
      ticket_total := ticket_total + wanted * tt.price_cents;
      count_all := count_all + wanted;
    end if;
  end loop;

  if count_all > 10 then raise exception 'too_many_tickets' using errcode = '22023'; end if;

  -- total_cents is what the buyer pays: tickets and stalls, plus the booking
  -- fee (the card fee) on the tickets only. fee_cents is plusespot's 5%
  -- commission, taken from the Host's share.
  update public.orders
    set total_cents = total + public.booking_fee_cents(ticket_total),
        booking_fee_cents = public.booking_fee_cents(ticket_total),
        fee_cents = round(total * 0.05)
    where id = new_order;

  if total = 0 then
    update public.orders set status = 'paid', paid_at = now() where id = new_order;
    perform public.issue_tickets(new_order);
    return query select new_order, 0, 'paid'::text;
  else
    return query select new_order, total + public.booking_fee_cents(ticket_total), 'pending'::text;
  end if;
end;
$$;
revoke all on function public.start_order(uuid, jsonb) from public, anon;
grant execute on function public.start_order(uuid, jsonb) to authenticated;

-- When the order is paid (free stalls at once, others when the payment
-- arrives), the application is paid too.
create or replace function public.stall_order_paid()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    update public.stall_applications set status = 'paid', paid_at = now()
      where order_id = new.id and status = 'approved';
  end if;
  return new;
end;
$$;
revoke all on function public.stall_order_paid() from public, anon, authenticated;
drop trigger if exists orders_stall_paid on public.orders;
create trigger orders_stall_paid after update of status on public.orders
  for each row execute function public.stall_order_paid();

$ddl$;

  select e.id, e.host_id into ev, h from public.events e where e.status = 'live' order by e.starts_at desc limit 1;
  if ev is null then raise exception 'DRYRUN: no live event to test with'; end if;
  update public.events set ends_at = now() + interval '5 days', starts_at = now() + interval '4 days', cancelled_at = null where id = ev;
  select p.id into s from public.profiles p where p.id <> h order by p.id limit 1;
  select p.id into other from public.profiles p where p.id <> h and p.id <> s order by p.id limit 1;
  if s is null then raise exception 'DRYRUN: no second account to test with'; end if;

  -- 1. seller registers
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  begin perform public.save_seller(true, 'M', 'Braai plates', '0825550143'); raise exception 'DRYRUN FAIL: short name accepted';
  exception when sqlstate '22023' then null; end;
  perform public.save_seller(true, 'Mama T Kitchen', 'Braai plates, pap', '082 555 0143');
  if not public.is_seller() then raise exception 'DRYRUN FAIL: not a seller after saving'; end if;
  if (select seller_phone from public.profiles where id = s) <> '0825550143' then raise exception 'DRYRUN FAIL: phone not cleaned'; end if;
  if (select count(*) from public.stall_offer(ev)) <> 0 then raise exception 'DRYRUN FAIL: offer before the Host made one'; end if;

  -- 2. only the Host sets stalls
  begin perform public.save_event_stalls(ev, true, 35000, 3, 2, 'Food'); raise exception 'DRYRUN FAIL: a seller set stalls';
  exception when sqlstate '42501' then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  perform public.save_event_stalls(ev, true, 35000, 3, 2, 'Food, no alcohol');
  perform public.save_event_stalls(ev, true, 35000, 3, 2, 'Food, no alcohol');
  if (select count(*) from public.ticket_types where event_id = ev and kind = 'stall') <> 1 then raise exception 'DRYRUN FAIL: not exactly one stall type'; end if;
  select id into stall from public.ticket_types where event_id = ev and kind = 'stall';
  if (select name from public.ticket_types where id = stall) <> 'Stall · lets in 2 people' then raise exception 'DRYRUN FAIL: stall name'; end if;
  begin perform public.apply_for_stall(ev, 1, 'My own goods'); raise exception 'DRYRUN FAIL: Host applied to own event';
  exception when sqlstate '42501' then null; end;

  -- 3. who sees the offer
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  select o.quantity, o.taken into n, m from public.stall_offer(ev) o;
  if n <> 3 or m <> 0 then raise exception 'DRYRUN FAIL: offer % %', n, m; end if;
  if (select count(*) from public.events_wanting_sellers() w where w.event_id = ev) <> 1 then raise exception 'DRYRUN FAIL: not in events wanting sellers'; end if;
  if other is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', other)::text, true);
    update public.profiles set also_seller = false where id = other;
    if (select count(*) from public.stall_offer(ev)) <> 0 then raise exception 'DRYRUN FAIL: a Goer was given the offer'; end if;
    begin perform public.apply_for_stall(ev, 1, 'Things'); raise exception 'DRYRUN FAIL: a Goer applied';
    exception when sqlstate '42501' then null; end;
    perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  end if;

  -- 4. apply; too many is refused; paying before approval is refused
  begin perform public.apply_for_stall(ev, 4, 'Braai plates'); raise exception 'DRYRUN FAIL: more than offered accepted';
  exception when sqlstate '22023' then null; end;
  app := public.apply_for_stall(ev, 2, 'Braai plates');
  begin perform public.start_order(ev, jsonb_build_array(jsonb_build_object('ticket_type_id', stall, 'quantity', 2))); raise exception 'DRYRUN FAIL: paid before approval';
  exception when sqlstate '42501' then null; end;
  begin perform public.answer_stall(app, true); raise exception 'DRYRUN FAIL: seller approved self';
  exception when sqlstate '42501' then null; end;

  -- 5. Host approves; stalls are held; 48 hours to pay
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  perform public.answer_stall(app, true);
  if (select status from public.stall_applications where id = app) <> 'approved' then raise exception 'DRYRUN FAIL: not approved'; end if;
  if (select pay_by from public.stall_applications where id = app) not between now() + interval '47 hours' and now() + interval '49 hours' then raise exception 'DRYRUN FAIL: pay_by'; end if;
  if public.stalls_taken(stall) <> 2 then raise exception 'DRYRUN FAIL: taken after approval %', public.stalls_taken(stall); end if;
  begin perform public.save_event_stalls(ev, true, 35000, 1, 2, null); raise exception 'DRYRUN FAIL: fewer stalls than taken';
  exception when sqlstate '22023' then null; end;
  -- a price change does not change what an approved seller pays
  perform public.save_event_stalls(ev, true, 50000, 3, 2, null);

  -- 6. the seller pays: exactly the price, no booking fee, 5% from the Host's share
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  begin perform public.start_order(ev, jsonb_build_array(jsonb_build_object('ticket_type_id', stall, 'quantity', 1))); raise exception 'DRYRUN FAIL: paid for a different number';
  exception when sqlstate '42501' then null; end;
  select o.order_id, o.total_cents, o.status into ord, n, st from public.start_order(ev, jsonb_build_array(jsonb_build_object('ticket_type_id', stall, 'quantity', 2))) o;
  if n <> 70000 or st <> 'pending' then raise exception 'DRYRUN FAIL: order % %', n, st; end if;
  if (select booking_fee_cents from public.orders where id = ord) <> 0 or (select fee_cents from public.orders where id = ord) <> 3500 then raise exception 'DRYRUN FAIL: fees'; end if;
  -- payment arrives
  update public.orders set status = 'paid', paid_at = now() where id = ord;
  perform public.issue_tickets(ord);
  if (select status from public.stall_applications where id = app) <> 'paid' then raise exception 'DRYRUN FAIL: application not paid'; end if;
  if (select count(*) from public.tickets where order_id = ord) <> 2 then raise exception 'DRYRUN FAIL: tickets issued %', (select count(*) from public.tickets where order_id = ord); end if;
  if public.stalls_taken(stall) <> 2 then raise exception 'DRYRUN FAIL: taken after paying %', public.stalls_taken(stall); end if;
  begin perform public.apply_for_stall(ev, 2, 'More'); raise exception 'DRYRUN FAIL: applied past what is left';
  exception when sqlstate '22023' then null; end;

  -- 7. a second application: declined, then another taken back
  app2 := public.apply_for_stall(ev, 1, 'Cold drinks');
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  perform public.answer_stall(app2, false);
  begin perform public.answer_stall(app2, true); raise exception 'DRYRUN FAIL: answered twice';
  exception when sqlstate '22023' then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  app2 := public.apply_for_stall(ev, 1, 'Cold drinks');
  perform public.withdraw_stall(app2);
  if (select status from public.stall_applications where id = app2) <> 'withdrawn' then raise exception 'DRYRUN FAIL: not withdrawn'; end if;

  -- 8. an approval that ran out of time frees the stall and cannot be paid
  app2 := public.apply_for_stall(ev, 1, 'Cold drinks');
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  perform public.answer_stall(app2, true);
  update public.stall_applications set pay_by = now() - interval '1 minute' where id = app2;
  if public.stalls_taken(stall) <> 2 then raise exception 'DRYRUN FAIL: expired approval still holds a stall'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  begin perform public.start_order(ev, jsonb_build_array(jsonb_build_object('ticket_type_id', stall, 'quantity', 1))); raise exception 'DRYRUN FAIL: paid after time ran out';
  exception when sqlstate '42501' then null; end;

  -- 9. tickets still work as before, with their booking fee
  select t.id, t.price_cents into tk, n from public.ticket_types t where t.event_id = ev and t.kind = 'ticket' and public.sellable_tickets(t.quantity) - t.sold >= 1 limit 1;
  if tk is not null then
    select o.total_cents into m from public.start_order(ev, jsonb_build_array(jsonb_build_object('ticket_type_id', tk, 'quantity', 1))) o;
    if m <> n + public.booking_fee_cents(n) then raise exception 'DRYRUN FAIL: ticket total % for price %', m, n; end if;
    notes := notes || ' ticket-order-ok';
  else notes := notes || ' (no ticket type to test)'; end if;

  -- 10. switching off keeps applications and takes no new ones
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  perform public.save_event_stalls(ev, false, null, null, null, null);
  if (select closed_at from public.ticket_types where id = stall) is null then raise exception 'DRYRUN FAIL: not closed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  begin perform public.apply_for_stall(ev, 1, 'Late'); raise exception 'DRYRUN FAIL: applied after closing';
  exception when sqlstate '22023' then null; end;

  -- 11. what visitors and Goers can read
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{}', true);
  select count(*) into n from public.ticket_types where kind = 'stall';
  if n <> 0 then raise exception 'DRYRUN FAIL: a visitor can read stalls'; end if;
  begin select count(*) into n from public.stall_applications; raise exception 'DRYRUN FAIL: a visitor can read applications';
  exception when insufficient_privilege then null; end;
  perform set_config('role', 'authenticated', true);
  if other is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', other)::text, true);
    select count(*) into n from public.ticket_types where kind = 'stall';
    select count(*) into m from public.stall_applications;
    if n <> 0 or m <> 0 then raise exception 'DRYRUN FAIL: a Goer reads stalls % applications %', n, m; end if;
    notes := notes || ' goer-sees-none';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', s)::text, true);
  select count(*) into n from public.ticket_types where kind = 'stall';
  select count(*) into m from public.stall_applications;
  if n <> 1 or m < 3 then raise exception 'DRYRUN FAIL: the seller reads stalls % applications %', n, m; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', h)::text, true);
  select count(*) into m from public.stall_applications where event_id = ev;
  if m < 3 then raise exception 'DRYRUN FAIL: the Host reads % applications', m; end if;
  perform set_config('role', 'postgres', true);

  if has_function_privilege('anon', 'public.stall_offer(uuid)', 'execute') or has_function_privilege('anon', 'public.apply_for_stall(uuid, integer, text)', 'execute')
     or has_function_privilege('authenticated', 'public.stalls_taken(uuid)', 'execute') then raise exception 'DRYRUN FAIL: function grants'; end if;

  raise exception 'DRYRUN OK: all stall checks passed.%', notes;

end $dry$;