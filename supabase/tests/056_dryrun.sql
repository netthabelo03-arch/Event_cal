-- Dry run for 056: paste into the SQL Editor and Run. It applies 056, runs every
-- payout check on made-up events, then undoes everything. The last line must say
-- "DRYRUN OK". Needs at least 4 accounts in the project (any role).
do $dry$
declare
  adm uuid; h1 uuid; h2 uuid; b uuid;
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; past1 uuid; past2 uuid;
  n integer; v bigint; r record; j jsonb; pid uuid; ids uuid[];
  function_ok boolean;
begin
  execute $ddl$
-- 056: Hosts are paid after the event, by Paystack Transfer (owner's decisions, 21 Dec 2026).
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.
-- Run the dry run first (supabase/tests/056_dryrun.sql): it changes nothing.
--
-- The rules (see claude/plusespot-payout-plan.md in the Project):
--   * No Host is paid before their event ends. Every payment lands in
--     plusespot's Paystack balance (no more split at checkout).
--   * Host levels decide when they are paid after the end:
--       new      fewer than 2 events finished before this one: all of it 3 days after the end
--       trusted  2 or more: 80% 1, 2 or 3 hours after the end (Admin's choice,
--                default 1), the rest 3 days after the end
--       paused   nothing goes out until an Admin clears the Host (the money
--                waits, shown to Admins as "held")
--     A Host becomes trusted by itself. Cancelling an event, or owing plusespot
--     money that their waiting payouts cannot cover, pauses them by itself.
--   * A Host who cancels owes plusespot the card fees on the refunds (the
--     booking fees given back to buyers), taken from their next payouts.
--     Admins can also set any level, with a reason.
--   * Admins can hold any event's payout (with a reason) and release it.
--   * Money a Host owes plusespot (for example a chargeback after they were
--     paid) is taken from their next payouts first.
--   * Reserve: 1% of each event's ticket money goes into plusespot's reserve
--     (out of plusespot's own 5%) until the reserve holds R20,000.
--   * Every Admin change, and every automatic level change, is logged.
--
-- The release-payouts Edge Function runs every 15 minutes
-- (supabase/057_schedule_payouts.sql): it calls plan_payouts(), then
-- claim_payouts(), sends each payout with a Paystack Transfer and records the
-- answer with record_payout(). The paystack-webhook records the final result.

-- ---------------------------------------------------------------------------
-- The numbers, in one place. The app uses the same ones (src/rules/payouts.js).
-- ---------------------------------------------------------------------------
create or replace function public.payout_final_days() returns integer language sql immutable set search_path = '' as $$ select 3; $$;
create or replace function public.payout_first_pct() returns integer language sql immutable set search_path = '' as $$ select 80; $$;
create or replace function public.trusted_after_events() returns integer language sql immutable set search_path = '' as $$ select 2; $$;
create or replace function public.reserve_pct() returns integer language sql immutable set search_path = '' as $$ select 1; $$;
create or replace function public.reserve_cap_cents() returns integer language sql immutable set search_path = '' as $$ select 2000000; $$;

-- ---------------------------------------------------------------------------
-- Orders paid before this script were split by Paystack at the sale: their
-- Hosts already have that money. They are marked once, the first time this
-- script runs, and never enter a payout.
-- ---------------------------------------------------------------------------
do $mark$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'orders' and column_name = 'paid_before_056') then
    alter table public.orders add column paid_before_056 boolean not null default false;
    update public.orders set paid_before_056 = true where status = 'paid';
  end if;
end;
$mark$;

-- ---------------------------------------------------------------------------
-- Where Hosts are paid: a Paystack transfer recipient (no more subaccounts).
-- ---------------------------------------------------------------------------
alter table public.host_payouts alter column subaccount_code drop not null;
alter table public.host_payouts drop constraint if exists host_payouts_subaccount_code_check;
alter table public.host_payouts add constraint host_payouts_subaccount_code_check
  check (subaccount_code is null or char_length(subaccount_code) between 1 and 40);
alter table public.host_payouts add column if not exists recipient_code text;
alter table public.host_payouts drop constraint if exists host_payouts_recipient_code_check;
alter table public.host_payouts add constraint host_payouts_recipient_code_check
  check (recipient_code is null or recipient_code ~ '^RCP_[A-Za-z0-9]+$');

-- ---------------------------------------------------------------------------
-- Per-event payout settings. Kept apart from events (which the public can
-- read) because the hold reason is an Admin's note. Nobody reads it directly.
-- ---------------------------------------------------------------------------
create table if not exists public.event_payout_settings (
  event_id uuid primary key references public.events (id) on delete cascade,
  hours smallint not null default 1 check (hours in (1, 2, 3)),
  held boolean not null default false,
  hold_reason text check (hold_reason is null or char_length(hold_reason) between 3 and 300),
  done_at timestamptz
);
alter table public.event_payout_settings enable row level security;
revoke all on table public.event_payout_settings from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Host levels set by an Admin or by the system (no row: worked out by itself).
-- ---------------------------------------------------------------------------
create table if not exists public.host_levels (
  host_id uuid primary key references auth.users (id) on delete cascade,
  level text not null check (level in ('new', 'trusted', 'paused')),
  reason text not null check (char_length(reason) between 3 and 300),
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now()
);
alter table public.host_levels enable row level security;
revoke all on table public.host_levels from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Money a Host owes plusespot, taken from their next payouts.
-- ---------------------------------------------------------------------------
create table if not exists public.host_debts (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  cents integer not null check (cents > 0),
  recovered_cents integer not null default 0 check (recovered_cents >= 0),
  reason text not null check (char_length(reason) between 3 and 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint host_debts_not_over check (recovered_cents <= cents)
);
create index if not exists host_debts_open on public.host_debts (host_id) where settled_at is null;
alter table public.host_debts enable row level security;
revoke all on table public.host_debts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Payouts: one row per payment to a Host (or per amount waiting).
--   held     waiting for an Admin (event held, Host paused, or 3 failed transfers)
--   ready    to be sent on the next run
--   sending  sent to Paystack, waiting for its answer
--   paid     the transfer went through (or the whole amount paid a debt)
--   failed   the transfer failed; the next run makes a new one
-- ---------------------------------------------------------------------------
create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  host_id uuid not null references auth.users (id) on delete cascade,
  part text not null check (part in ('first', 'final')),
  gross_cents integer not null check (gross_cents > 0),
  debt_cents integer not null default 0 check (debt_cents >= 0),
  net_cents integer generated always as (gross_cents - debt_cents) stored,
  status text not null default 'ready' check (status in ('held', 'ready', 'sending', 'paid', 'failed')),
  hold_reason text check (hold_reason in ('event_held', 'host_paused', 'too_many_failures')),
  transfer_code text check (transfer_code is null or char_length(transfer_code) <= 60),
  failure text check (failure is null or char_length(failure) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  paid_at timestamptz,
  constraint payouts_debt_not_over check (debt_cents <= gross_cents),
  constraint payouts_held_has_reason check ((status = 'held') = (hold_reason is not null))
);
create index if not exists payouts_event on public.payouts (event_id);
create index if not exists payouts_host on public.payouts (host_id);
create index if not exists payouts_open on public.payouts (status) where status in ('held', 'ready', 'sending');
alter table public.payouts enable row level security;
revoke all on table public.payouts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The reserve: one top-up per event (1% of its ticket money), and Admin uses.
-- ---------------------------------------------------------------------------
create table if not exists public.reserve_entries (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  event_id uuid unique references public.events (id) on delete set null,
  debt_id uuid references public.host_debts (id) on delete set null,
  cents integer not null check (cents <> 0),
  reason text not null check (char_length(reason) between 3 and 300),
  admin_id uuid references auth.users (id) on delete set null
);
alter table public.reserve_entries enable row level security;
revoke all on table public.reserve_entries from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The log: every Admin change, and every automatic level change.
-- ---------------------------------------------------------------------------
create table if not exists public.payout_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid references auth.users (id) on delete set null,
  host_id uuid references auth.users (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  what text not null check (what in ('hours', 'hold', 'release', 'level', 'debt', 'reserve')),
  old_value text,
  new_value text,
  reason text
);
create index if not exists payout_log_at on public.payout_log (at desc);
alter table public.payout_log enable row level security;
revoke all on table public.payout_log from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers.
-- ---------------------------------------------------------------------------

-- The Host's share of an event: what buyers paid for tickets, less the booking
-- fee, plusespot's 5% and anything refunded. A cancelled order is refunded in
-- full, so it adds nothing. Orders split at the sale before 056 are left out.
create or replace function public.event_host_share(p_event_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(greatest(0, o.total_cents - o.booking_fee_cents - o.fee_cents - coalesce(o.refund_cents, 0))), 0)::bigint
  from public.orders o
  where o.event_id = p_event_id and o.status = 'paid' and not o.paid_before_056;
$$;
revoke all on function public.event_host_share(uuid) from public, anon, authenticated;

-- What a Host's level is for an event that ends at p_at: an Admin's (or the
-- system's) setting, else trusted once 2 of their events had ended before it.
create or replace function public.host_level_at(p_host_id uuid, p_at timestamptz)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select l.level from public.host_levels l where l.host_id = p_host_id),
    case when (select count(*) from public.events e
               where e.host_id = p_host_id and e.status = 'live' and e.ends_at < p_at) >= public.trusted_after_events()
         then 'trusted' else 'new' end);
$$;
revoke all on function public.host_level_at(uuid, timestamptz) from public, anon, authenticated;

-- Money waiting for a Host: their share of ended or upcoming live events not
-- yet paid out. Used to decide whether a debt can be taken from it.
create or replace function public.host_money_waiting(p_host_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(public.event_host_share(e.id)
    - (select coalesce(sum(p.gross_cents), 0) from public.payouts p where p.event_id = e.id and p.status in ('sending', 'paid'))), 0)::bigint
  from public.events e
  left join public.event_payout_settings s on s.event_id = e.id
  where e.host_id = p_host_id and e.status = 'live' and s.done_at is null;
$$;
revoke all on function public.host_money_waiting(uuid) from public, anon, authenticated;

create or replace function public.host_open_debt(p_host_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(d.cents - d.recovered_cents), 0)::bigint from public.host_debts d where d.host_id = p_host_id and d.settled_at is null;
$$;
revoke all on function public.host_open_debt(uuid) from public, anon, authenticated;

create or replace function public.reserve_balance()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(sum(cents), 0)::bigint from public.reserve_entries; $$;
revoke all on function public.reserve_balance() from public, anon, authenticated;

-- Put a Host's waiting payouts on hold, or let them go again, after a level change.
create or replace function public.apply_host_level(p_host_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.host_levels l where l.host_id = p_host_id and l.level = 'paused') then
    update public.payouts set status = 'held', hold_reason = 'host_paused'
      where host_id = p_host_id and status = 'ready';
  else
    update public.payouts p set status = 'ready', hold_reason = null
      where p.host_id = p_host_id and p.status = 'held' and p.hold_reason = 'host_paused'
        and not exists (select 1 from public.event_payout_settings s where s.event_id = p.event_id and s.held);
    update public.payouts p set hold_reason = 'event_held'
      where p.host_id = p_host_id and p.status = 'held' and p.hold_reason = 'host_paused';
  end if;
end;
$$;
revoke all on function public.apply_host_level(uuid) from public, anon, authenticated;

-- Pause a Host automatically (unless an Admin already paused them).
create or replace function public.pause_host(p_host_id uuid, p_reason text, p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  before text := public.host_level_at(p_host_id, now());
begin
  if exists (select 1 from public.host_levels l where l.host_id = p_host_id and l.level = 'paused') then return; end if;
  insert into public.host_levels (host_id, level, reason, set_by, set_at)
    values (p_host_id, 'paused', left(p_reason, 300), null, now())
    on conflict (host_id) do update set level = 'paused', reason = excluded.reason, set_by = null, set_at = now();
  insert into public.payout_log (admin_id, host_id, event_id, what, old_value, new_value, reason)
    values (null, p_host_id, p_event_id, 'level', before, 'paused', left(p_reason, 300));
  perform public.apply_host_level(p_host_id);
end;
$$;
revoke all on function public.pause_host(uuid, text, uuid) from public, anon, authenticated;

-- A Host who cancels an event is paused until an Admin clears them, and owes
-- plusespot what the refunds cost it (owner's decision, 21 Dec 2026): every
-- buyer gets the booking fee back, but Paystack keeps its card fee, which is
-- what the booking fee paid for. For orders split at the sale before 056 the
-- Host already has their share, so that is owed back too. The orders still to
-- be refunded are the paid ones not yet refunded (cancel_event marks them
-- right after this runs). The debt comes off the Host's next payouts.
create or replace function public.pause_host_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  fees bigint;
  shares bigint;
  owed bigint;
  why text;
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    select coalesce(sum(o.booking_fee_cents), 0),
           coalesce(sum(o.total_cents - o.booking_fee_cents - o.fee_cents) filter (where o.paid_before_056), 0)
      into fees, shares
      from public.orders o
      where o.event_id = new.id and o.status = 'paid' and o.refund_status is null and o.total_cents > 0;
    owed := fees + greatest(shares, 0);
    if owed > 0 then
      why := left('Cancelled ' || new.title || ': card fees on the refunds'
                  || case when shares > 0 then ' and ticket money already paid to the Host' else '' end, 300);
      insert into public.host_debts (host_id, event_id, cents, reason, created_by) values (new.host_id, new.id, owed, why, null);
      insert into public.payout_log (admin_id, host_id, event_id, what, new_value, reason)
        values (null, new.host_id, new.id, 'debt', owed::text, why);
    end if;
    perform public.pause_host(new.host_id, left('Cancelled an event: ' || new.title, 300), new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.pause_host_on_cancel() from public, anon, authenticated;
drop trigger if exists events_pause_host_on_cancel on public.events;
create trigger events_pause_host_on_cancel after update of status on public.events
  for each row execute function public.pause_host_on_cancel();

-- ---------------------------------------------------------------------------
-- The payout run (the release-payouts Edge Function only).
-- ---------------------------------------------------------------------------

-- Work out what is due for every ended event and write it down as payouts.
-- Returns how many payouts it made.
create or replace function public.plan_payouts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
  lvl text;
  owed bigint;
  done bigint;
  target bigint;
  diff bigint;
  d record;
  take bigint;
  debt bigint;
  fails integer;
  st text;
  why text;
  kept bigint;
  room bigint;
  made integer := 0;
begin
  -- One run at a time.
  if not pg_try_advisory_xact_lock(56056) then return 0; end if;
  insert into public.event_payout_settings (event_id)
    select ev.id from public.events ev where ev.status = 'live' and ev.ends_at <= now()
    on conflict (event_id) do nothing;

  for e in
    select ev.id, ev.host_id, ev.ends_at, ev.title, s.hours, s.held
    from public.events ev
    join public.event_payout_settings s on s.event_id = ev.id
    where ev.status = 'live' and s.done_at is null
      and ev.ends_at + make_interval(hours => s.hours) <= now()
    order by ev.ends_at
  loop
    owed := public.event_host_share(e.id);

    -- The reserve: 1% of the event's ticket money, once, until it holds R20,000.
    if not exists (select 1 from public.reserve_entries r where r.event_id = e.id) then
      select coalesce(sum(greatest(0, o.total_cents - o.booking_fee_cents - coalesce(o.refund_cents, 0))), 0) into kept
        from public.orders o where o.event_id = e.id and o.status = 'paid' and not o.paid_before_056;
      room := public.reserve_cap_cents() - public.reserve_balance();
      take := least(kept * public.reserve_pct() / 100, greatest(room, 0));
      if take > 0 then
        insert into public.reserve_entries (event_id, cents, reason) values (e.id, take, '1% of the ticket money for ' || left(e.title, 200));
      end if;
    end if;

    select coalesce(sum(p.gross_cents), 0) into done from public.payouts p where p.event_id = e.id and p.status <> 'failed';
    lvl := public.host_level_at(e.host_id, e.ends_at);
    if now() >= e.ends_at + make_interval(days => public.payout_final_days()) then
      target := owed;
    elsif lvl = 'trusted' then
      target := owed * public.payout_first_pct() / 100;
    else
      target := 0;
    end if;
    diff := target - done;

    if diff <= 0 then
      if target = owed and not exists (select 1 from public.payouts p where p.event_id = e.id and p.status in ('held', 'ready', 'sending', 'failed')) then
        update public.event_payout_settings set done_at = now() where event_id = e.id;
      end if;
      continue;
    end if;

    -- A failed transfer is tried again on the next run; after 3 (since an Admin
    -- last released this event) it waits for an Admin.
    select count(*) into fails from public.payouts p
      where p.event_id = e.id and p.status = 'failed'
        and p.created_at > coalesce((select max(g.at) from public.payout_log g where g.event_id = e.id and g.what = 'release'), '-infinity');
    if e.held then st := 'held'; why := 'event_held';
    elsif lvl = 'paused' then st := 'held'; why := 'host_paused';
    elsif fails >= 3 then st := 'held'; why := 'too_many_failures';
    else st := 'ready'; why := null;
    end if;

    -- Money the Host owes plusespot comes out first.
    debt := 0;
    for d in
      select x.id, x.cents - x.recovered_cents as open from public.host_debts x
      where x.host_id = e.host_id and x.settled_at is null and x.cents > x.recovered_cents
      order by x.created_at for update
    loop
      exit when debt >= diff;
      take := least(d.open, diff - debt);
      update public.host_debts
        set recovered_cents = recovered_cents + take,
            settled_at = case when recovered_cents + take >= cents then now() else null end
        where id = d.id;
      debt := debt + take;
    end loop;

    if debt >= diff then st := 'paid'; why := null; end if;
    insert into public.payouts (event_id, host_id, part, gross_cents, debt_cents, status, hold_reason, paid_at)
      values (e.id, e.host_id, case when target = owed then 'final' else 'first' end, diff, debt, st, why,
              case when st = 'paid' then now() end);
    made := made + 1;
  end loop;

  return made;
end;
$$;
revoke all on function public.plan_payouts() from public, anon, authenticated;
grant execute on function public.plan_payouts() to service_role;

-- Take the payouts that are ready (and whose Host has bank details) for sending.
-- p_need_bank false is for demo mode only (no real money moves).
create or replace function public.claim_payouts(p_need_bank boolean default true)
returns table (payout_id uuid, net_cents integer, recipient_code text, event_title text, host_id uuid)
language sql
security definer
set search_path = ''
as $$
  update public.payouts p
    set status = 'sending', sent_at = now()
    from public.events ev
    where p.status = 'ready' and p.net_cents > 0
      and ev.id = p.event_id
      and (not p_need_bank or exists (select 1 from public.host_payouts hp where hp.host_id = p.host_id and hp.recipient_code is not null))
    returning p.id, p.net_cents, (select hp.recipient_code from public.host_payouts hp where hp.host_id = p.host_id), ev.title, p.host_id;
$$;
revoke all on function public.claim_payouts(boolean) from public, anon, authenticated;
grant execute on function public.claim_payouts(boolean) to service_role;

-- Payouts sent more than 30 minutes ago with no answer yet: the function asks
-- Paystack about each one (a lost answer must never lead to paying twice).
create or replace function public.stale_payouts()
returns table (payout_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.payouts p where p.status = 'sending' and p.sent_at < now() - interval '30 minutes' order by p.sent_at limit 50;
$$;
revoke all on function public.stale_payouts() from public, anon, authenticated;
grant execute on function public.stale_payouts() to service_role;

-- Record Paystack's answer for a payout: paid, pending (still sending) or failed.
create or replace function public.record_payout(p_payout_id uuid, p_result text, p_transfer_code text, p_failure text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payouts;
begin
  select * into p from public.payouts where id = p_payout_id for update;
  if not found then return 'unknown_payout'; end if;
  if p_result = 'paid' then
    -- Only from sending: a failed payout may already have been replaced.
    if p.status <> 'sending' then return 'ignored'; end if;
    update public.payouts set status = 'paid', paid_at = now(), failure = null,
      transfer_code = coalesce(left(p_transfer_code, 60), transfer_code) where id = p.id;
  elsif p_result = 'pending' then
    if p.status <> 'sending' then return 'ignored'; end if;
    update public.payouts set transfer_code = coalesce(left(p_transfer_code, 60), transfer_code) where id = p.id;
  elsif p_result = 'failed' then
    if p.status not in ('sending', 'paid') then return 'ignored'; end if;
    -- Also when Paystack reverses a paid transfer: the money came back.
    update public.payouts set status = 'failed', paid_at = null, failure = left(coalesce(nullif(p_failure, ''), 'Transfer failed'), 300),
      transfer_code = coalesce(left(p_transfer_code, 60), transfer_code) where id = p.id;
    update public.event_payout_settings set done_at = null where event_id = p.event_id;
  else
    return 'ignored';
  end if;
  return p_result;
end;
$$;
revoke all on function public.record_payout(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_payout(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Admin controls. Each checks is_admin() and writes the log.
-- ---------------------------------------------------------------------------
create or replace function public.must_be_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admins_only' using errcode = '42501'; end if;
end;
$$;
revoke all on function public.must_be_admin() from public, anon, authenticated;

create or replace function public.clean_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  r text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
begin
  if char_length(r) < 3 or char_length(r) > 300 then raise exception 'reason_needed' using errcode = '22023'; end if;
  return r;
end;
$$;
revoke all on function public.clean_reason(text) from public, anon, authenticated;

-- 1, 2 or 3 hours after the end.
create or replace function public.admin_set_payout_hours(p_event_id uuid, p_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  before smallint;
  e public.events;
begin
  perform public.must_be_admin();
  if p_hours not in (1, 2, 3) then raise exception 'bad_hours' using errcode = '22023'; end if;
  select * into e from public.events where id = p_event_id;
  if not found then raise exception 'unknown_event' using errcode = '22023'; end if;
  insert into public.event_payout_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select hours into before from public.event_payout_settings where event_id = p_event_id for update;
  if before = p_hours then return; end if;
  update public.event_payout_settings set hours = p_hours where event_id = p_event_id;
  insert into public.payout_log (admin_id, host_id, event_id, what, old_value, new_value)
    values (auth.uid(), e.host_id, p_event_id, 'hours', before::text, p_hours::text);
end;
$$;
revoke all on function public.admin_set_payout_hours(uuid, integer) from public, anon;
grant execute on function public.admin_set_payout_hours(uuid, integer) to authenticated;

create or replace function public.admin_hold_payout(p_event_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := public.clean_reason(p_reason);
  e public.events;
begin
  perform public.must_be_admin();
  select * into e from public.events where id = p_event_id;
  if not found then raise exception 'unknown_event' using errcode = '22023'; end if;
  insert into public.event_payout_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  update public.event_payout_settings set held = true, hold_reason = r where event_id = p_event_id;
  update public.payouts set status = 'held', hold_reason = 'event_held' where event_id = p_event_id and status = 'ready';
  insert into public.payout_log (admin_id, host_id, event_id, what, old_value, new_value, reason)
    values (auth.uid(), e.host_id, p_event_id, 'hold', null, 'held', r);
end;
$$;
revoke all on function public.admin_hold_payout(uuid, text) from public, anon;
grant execute on function public.admin_hold_payout(uuid, text) to authenticated;

-- Release an event's payout. Also lets failed transfers be tried again.
create or replace function public.admin_release_payout(p_event_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := public.clean_reason(p_reason);
  e public.events;
  paused boolean;
begin
  perform public.must_be_admin();
  select * into e from public.events where id = p_event_id;
  if not found then raise exception 'unknown_event' using errcode = '22023'; end if;
  insert into public.event_payout_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  update public.event_payout_settings set held = false, hold_reason = null where event_id = p_event_id;
  paused := exists (select 1 from public.host_levels l where l.host_id = e.host_id and l.level = 'paused');
  update public.payouts
    set status = case when paused then 'held' else 'ready' end,
        hold_reason = case when paused then 'host_paused' end
    where event_id = p_event_id and status = 'held';
  -- Failed transfers before this release no longer count towards the limit of 3 (plan_payouts).
  insert into public.payout_log (admin_id, host_id, event_id, what, old_value, new_value, reason)
    values (auth.uid(), e.host_id, p_event_id, 'release', 'held', case when paused then 'waiting: Host paused' else 'released' end, r);
end;
$$;
revoke all on function public.admin_release_payout(uuid, text) from public, anon;
grant execute on function public.admin_release_payout(uuid, text) to authenticated;

-- 'auto' (worked out by itself), 'new', 'trusted' or 'paused'.
create or replace function public.admin_set_host_level(p_host_id uuid, p_level text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := public.clean_reason(p_reason);
  before text;
begin
  perform public.must_be_admin();
  if p_level not in ('auto', 'new', 'trusted', 'paused') then raise exception 'bad_level' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_host_id) then raise exception 'unknown_host' using errcode = '22023'; end if;
  before := coalesce((select l.level from public.host_levels l where l.host_id = p_host_id), 'auto');
  if p_level = 'auto' then
    delete from public.host_levels where host_id = p_host_id;
  else
    insert into public.host_levels (host_id, level, reason, set_by, set_at) values (p_host_id, p_level, r, auth.uid(), now())
      on conflict (host_id) do update set level = excluded.level, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  end if;
  insert into public.payout_log (admin_id, host_id, what, old_value, new_value, reason)
    values (auth.uid(), p_host_id, 'level', before, p_level, r);
  perform public.apply_host_level(p_host_id);
end;
$$;
revoke all on function public.admin_set_host_level(uuid, text, text) from public, anon;
grant execute on function public.admin_set_host_level(uuid, text, text) to authenticated;

-- Record money a Host owes plusespot (for example a chargeback after they were
-- paid). It comes out of their next payouts; if what is waiting for them
-- cannot cover it, they are paused.
create or replace function public.admin_add_debt(p_host_id uuid, p_event_id uuid, p_cents integer, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := public.clean_reason(p_reason);
  new_id uuid;
begin
  perform public.must_be_admin();
  if p_cents is null or p_cents <= 0 or p_cents > 100000000 then raise exception 'bad_amount' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_host_id) then raise exception 'unknown_host' using errcode = '22023'; end if;
  if p_event_id is not null and not exists (select 1 from public.events e where e.id = p_event_id and e.host_id = p_host_id) then
    raise exception 'unknown_event' using errcode = '22023';
  end if;
  insert into public.host_debts (host_id, event_id, cents, reason, created_by) values (p_host_id, p_event_id, p_cents, r, auth.uid())
    returning id into new_id;
  insert into public.payout_log (admin_id, host_id, event_id, what, new_value, reason)
    values (auth.uid(), p_host_id, p_event_id, 'debt', p_cents::text, r);
  if public.host_open_debt(p_host_id) > public.host_money_waiting(p_host_id) then
    perform public.pause_host(p_host_id, 'Owes plusespot more than is waiting to be paid to them', p_event_id);
  end if;
  return new_id;
end;
$$;
revoke all on function public.admin_add_debt(uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_add_debt(uuid, uuid, integer, text) to authenticated;

-- Pay what is left of a debt out of the reserve (as far as the reserve goes).
create or replace function public.admin_cover_debt(p_debt_id uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := public.clean_reason(p_reason);
  d public.host_debts;
  amount bigint;
begin
  perform public.must_be_admin();
  select * into d from public.host_debts where id = p_debt_id for update;
  if not found or d.settled_at is not null then raise exception 'unknown_debt' using errcode = '22023'; end if;
  amount := least(d.cents - d.recovered_cents, public.reserve_balance());
  if amount <= 0 then raise exception 'reserve_empty' using errcode = '22023'; end if;
  insert into public.reserve_entries (debt_id, cents, reason, admin_id) values (d.id, -amount, r, auth.uid());
  update public.host_debts
    set recovered_cents = recovered_cents + amount,
        settled_at = case when recovered_cents + amount >= cents then now() else null end
    where id = d.id;
  insert into public.payout_log (admin_id, host_id, event_id, what, old_value, new_value, reason)
    values (auth.uid(), d.host_id, d.event_id, 'reserve', null, (-amount)::text, r);
  return amount;
end;
$$;
revoke all on function public.admin_cover_debt(uuid, text) from public, anon;
grant execute on function public.admin_cover_debt(uuid, text) to authenticated;

-- Everything the Admin Payouts screen shows.
create or replace function public.admin_payouts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.must_be_admin();
  return jsonb_build_object(
    'now', now(),
    'reserve_cents', public.reserve_balance(),
    'reserve_cap_cents', public.reserve_cap_cents(),
    'events', coalesce((
      select jsonb_agg(x order by x.ends_at) from (
        select e.id, e.title, e.host_id, e.host_name, e.starts_at, e.ends_at,
               coalesce(s.hours, 1) as hours, coalesce(s.held, false) as held, s.hold_reason,
               public.host_level_at(e.host_id, e.ends_at) as level,
               public.event_host_share(e.id) as owed_cents,
               (select coalesce(sum(p.net_cents), 0) from public.payouts p where p.event_id = e.id and p.status = 'paid') as paid_cents,
               (select coalesce(sum(p.debt_cents), 0) from public.payouts p where p.event_id = e.id and p.status <> 'failed') as debt_cents,
               (select coalesce(sum(p.gross_cents), 0) from public.payouts p where p.event_id = e.id and p.status = 'held') as held_cents,
               (select count(*) from public.payouts p where p.event_id = e.id and p.status = 'failed') as failed,
               exists (select 1 from public.host_payouts hp where hp.host_id = e.host_id and hp.recipient_code is not null) as bank_ready
        from public.events e
        left join public.event_payout_settings s on s.event_id = e.id
        where e.status = 'live' and s.done_at is null and e.ends_at < now() + interval '14 days'
          and exists (select 1 from public.orders o where o.event_id = e.id and o.status = 'paid' and o.total_cents > 0)
      ) x), '[]'::jsonb),
    'hosts', coalesce((
      select jsonb_agg(jsonb_build_object('host_id', l.host_id, 'name', coalesce(p.full_name, ''), 'level', l.level,
                                          'reason', l.reason, 'by_admin', l.set_by is not null, 'at', l.set_at) order by l.set_at desc)
      from public.host_levels l left join public.profiles p on p.id = l.host_id), '[]'::jsonb),
    'debts', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'host_id', d.host_id, 'name', coalesce(p.full_name, ''), 'event_id', d.event_id,
                                          'cents', d.cents, 'recovered_cents', d.recovered_cents, 'reason', d.reason, 'at', d.created_at) order by d.created_at)
      from public.host_debts d left join public.profiles p on p.id = d.host_id where d.settled_at is null), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(y order by y.created_at desc) from (
        select p.id, p.event_id, e.title, p.part, p.gross_cents, p.debt_cents, p.net_cents, p.status, p.hold_reason, p.failure, p.created_at, p.paid_at
        from public.payouts p join public.events e on e.id = p.event_id
        order by p.created_at desc limit 50) y), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(z order by z.at desc) from (
        select g.at, g.what, g.old_value, g.new_value, g.reason, g.event_id, g.host_id,
               coalesce(a.full_name, '') as admin_name, g.admin_id is null as automatic,
               (select e.title from public.events e where e.id = g.event_id) as title,
               (select h.full_name from public.profiles h where h.id = g.host_id) as host_name
        from public.payout_log g left join public.profiles a on a.id = g.admin_id
        order by g.at desc limit 50) z), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_payouts() from public, anon;
grant execute on function public.admin_payouts() to authenticated;

-- ---------------------------------------------------------------------------
-- What a Host sees about their own money (no Admin notes).
-- ---------------------------------------------------------------------------
create or replace function public.my_payouts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'level', public.host_level_at(auth.uid(), now()),
    'debt_cents', public.host_open_debt(auth.uid()),
    'bank_ready', exists (select 1 from public.host_payouts hp where hp.host_id = auth.uid() and hp.recipient_code is not null),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_id', e.id,
        'ends_at', e.ends_at,
        'level', public.host_level_at(e.host_id, e.ends_at),
        'hours', coalesce(s.hours, 1),
        'held', coalesce(s.held, false),
        'owed_cents', public.event_host_share(e.id),
        'paid_cents', (select coalesce(sum(p.net_cents), 0) from public.payouts p where p.event_id = e.id and p.status = 'paid'),
        'debt_cents', (select coalesce(sum(p.debt_cents), 0) from public.payouts p where p.event_id = e.id and p.status <> 'failed'),
        'sending_cents', (select coalesce(sum(p.net_cents), 0) from public.payouts p where p.event_id = e.id and p.status in ('ready', 'sending')),
        'done', s.done_at is not null))
      from public.events e
      left join public.event_payout_settings s on s.event_id = e.id
      where e.host_id = auth.uid() and e.status = 'live' and e.ends_at > now() - interval '60 days'), '[]'::jsonb));
$$;
revoke all on function public.my_payouts() from public, anon;
grant execute on function public.my_payouts() to authenticated;

$ddl$;
  -- Four existing accounts play Admin, a new Host, a trusted Host and a buyer
  -- (their roles and levels are set here only; everything is undone at the end).
  select array_agg(id) into ids from (select p.id from public.profiles p order by p.created_at limit 4) x;
  if coalesce(array_length(ids, 1), 0) < 4 then raise exception 'DRYRUN needs at least 4 accounts in the project to run'; end if;
  adm := ids[1]; h1 := ids[2]; h2 := ids[3]; b := ids[4];
  update public.profiles set role = 'host', also_artist = false where id in (h1, h2);
  insert into public.admins (user_id) values (adm) on conflict do nothing;
  delete from public.admins where user_id in (h1, h2);
  delete from public.host_levels where host_id in (h1, h2);
  insert into public.host_levels (host_id, level, reason) values (h1, 'new', 'dry run');
  delete from public.host_debts where host_id in (h1, h2);
  delete from public.reserve_entries;
  -- helper: a live event that ended p hours ago, with one paid R200 order
  create temp table mk (id uuid, host uuid, ago interval) on commit drop;
  -- H2 has two earlier finished events -> trusted
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Old one', now() - interval '40 days', now() - interval '39 days', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into past1;
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Old two', now() - interval '20 days', now() - interval '19 days', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into past2;
  insert into public.event_payout_settings (event_id, done_at) values (past1, now()), (past2, now());

  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h1, 'New host night', now() - interval '6 hours', now() - interval '2 hours', 'Hall', 'music', h1 || '/a.mp4', 'live') returning id into e1;
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Trusted night', now() - interval '6 hours', now() - interval '2 hours', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into e2;
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Late payout', now() - interval '6 hours', now() - interval '90 minutes', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into e3;
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Held one', now() - interval '6 hours', now() - interval '2 hours', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into e4;
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Future gig', now() + interval '10 days', now() + interval '10 days 4 hours', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into e5;

  -- R200 ticket each: total 200 + booking fee; fee 10 (5%)
  insert into public.orders (buyer_id, event_id, status, total_cents, booking_fee_cents, fee_cents, paid_at)
    select b, x, 'paid', 20000 + public.booking_fee_cents(20000), public.booking_fee_cents(20000), 1000, now() - interval '3 days'
    from unnest(array[e1, e2, e3, e4]) x;
  -- e2 also has an order half refunded (buyer got R100 back): Host keeps R100 - R10
  insert into public.orders (buyer_id, event_id, status, total_cents, booking_fee_cents, fee_cents, paid_at, refund_status, refund_reason, refund_cents)
    values (b, e2, 'paid', 20000 + public.booking_fee_cents(20000), public.booking_fee_cents(20000), 1000, now() - interval '20 days', 'processed', 'buyer', 10000);

  if public.event_host_share(e1) <> 19000 then raise exception 'DRYRUN FAIL share e1 %', public.event_host_share(e1); end if;
  if public.event_host_share(e2) <> 19000 + 9000 then raise exception 'DRYRUN FAIL share e2 %', public.event_host_share(e2); end if;
  if public.host_level_at(h1, now()) <> 'new' then raise exception 'DRYRUN FAIL h1 level'; end if;
  if public.host_level_at(h2, now()) <> 'trusted' then raise exception 'DRYRUN FAIL h2 level'; end if;

  -- Admin holds e4 before the run; e3 is set to 2 hours by an Admin
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.admin_hold_payout(e4, 'Complaints from buyers');
  perform public.admin_set_payout_hours(e3, 2);
  perform set_config('request.jwt.claims', '', true);

  -- RUN 1 (about 2 hours after the end)
  n := public.plan_payouts();
  -- e1 new host: nothing yet. e2 trusted 1h: 80% of 28000 = 22400. e3 at 2h but ended 90 min ago: nothing. e4 held: 80% held.
  if exists (select 1 from public.payouts where event_id = e1) then raise exception 'DRYRUN FAIL new host paid early'; end if;
  select gross_cents, status into r from public.payouts where event_id = e2;
  if r.gross_cents <> 22400 or r.status <> 'ready' then raise exception 'DRYRUN FAIL e2 first %', r; end if;
  if exists (select 1 from public.payouts where event_id = e3) then raise exception 'DRYRUN FAIL e3 paid before its 2 hours'; end if;
  select gross_cents, status, hold_reason into r from public.payouts where event_id = e4;
  if r.gross_cents <> 15200 or r.status <> 'held' or r.hold_reason <> 'event_held' then raise exception 'DRYRUN FAIL e4 held %', r; end if;
  if public.plan_payouts() <> 0 then raise exception 'DRYRUN FAIL second run made more payouts'; end if;
  -- the reserve: 1% of R200 per event (e2: R200 + R100 kept)
  if (select cents from public.reserve_entries where event_id = e1) <> 200 then raise exception 'DRYRUN FAIL reserve e1'; end if;
  if (select cents from public.reserve_entries where event_id = e2) <> 300 then raise exception 'DRYRUN FAIL reserve e2'; end if;

  -- No bank details: nothing is claimed
  if (select count(*) from public.claim_payouts()) <> 0 then raise exception 'DRYRUN FAIL claimed without bank'; end if;
  -- Demo mode (no real money) claims without bank details; undo it for the rest of the test
  if (select count(*) from public.claim_payouts(false)) <> 1 then raise exception 'DRYRUN FAIL demo claim'; end if;
  update public.payouts set status = 'ready', sent_at = null where event_id = e2;
  insert into public.host_payouts (host_id, business_name, bank_name, account_last4, recipient_code) values (h2, 'T', 'Bank', '1234', 'RCP_abc')
    on conflict (host_id) do update set recipient_code = 'RCP_abc';
  delete from public.host_payouts where host_id = h1;
  select * into r from public.claim_payouts();
  if r.net_cents <> 22400 or r.recipient_code <> 'RCP_abc' then raise exception 'DRYRUN FAIL claim %', r; end if;
  if public.record_payout(r.payout_id, 'pending', 'TRF_1', null) <> 'pending' then raise exception 'DRYRUN FAIL pending'; end if;
  if public.record_payout(r.payout_id, 'paid', 'TRF_1', null) <> 'paid' then raise exception 'DRYRUN FAIL paid'; end if;
  if public.record_payout(r.payout_id, 'paid', 'TRF_1', null) <> 'ignored' then raise exception 'DRYRUN FAIL paid twice'; end if;

  -- e3 reaches its 2 hours
  update public.events set ends_at = now() - interval '2 hours 5 minutes', starts_at = now() - interval '7 hours' where id = e3;
  perform public.plan_payouts();
  if (select gross_cents from public.payouts where event_id = e3) <> 15200 then raise exception 'DRYRUN FAIL e3 first'; end if;

  -- Failed transfers: 3 fail, then the 4th waits for an Admin
  for i in 1..3 loop
    select payout_id into pid from public.claim_payouts() where payout_id in (select id from public.payouts where event_id = e3);
    if pid is null then raise exception 'DRYRUN FAIL nothing to claim on try %', i; end if;
    perform public.record_payout(pid, 'failed', null, 'Insufficient balance');
    perform public.plan_payouts();
  end loop;
  select status, hold_reason into r from public.payouts where event_id = e3 and status <> 'failed';
  if r.status <> 'held' or r.hold_reason <> 'too_many_failures' then raise exception 'DRYRUN FAIL 4th try not held %', r; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.admin_release_payout(e3, 'Balance topped up');
  perform set_config('request.jwt.claims', '', true);
  if (select status from public.payouts where event_id = e3 and status <> 'failed') <> 'ready' then raise exception 'DRYRUN FAIL release after failures'; end if;
  perform public.plan_payouts();
  if (select count(*) from public.payouts where event_id = e3 and status in ('ready','held')) <> 1 then raise exception 'DRYRUN FAIL duplicate after release'; end if;

  -- 3 days later: final parts (new host gets everything)
  update public.events set ends_at = ends_at - interval '3 days', starts_at = starts_at - interval '3 days' where id in (e1, e2);
  perform public.plan_payouts();
  select gross_cents, part, status into r from public.payouts where event_id = e1;
  if r.gross_cents <> 19000 or r.part <> 'final' or r.status <> 'ready' then raise exception 'DRYRUN FAIL e1 final %', r; end if;
  select gross_cents, part into r from public.payouts where event_id = e2 and part = 'final';
  if r.gross_cents <> 28000 - 22400 then raise exception 'DRYRUN FAIL e2 final %', r; end if;
  select payout_id into pid from public.claim_payouts() where payout_id in (select id from public.payouts where event_id = e2 and part = 'final');
  perform public.record_payout(pid, 'paid', 'TRF_2', null);
  perform public.plan_payouts();
  if (select done_at from public.event_payout_settings where event_id = e2) is null then raise exception 'DRYRUN FAIL e2 not done'; end if;
  -- A reversed transfer reopens the event and the money is sent again
  perform public.record_payout(pid, 'failed', 'TRF_2', 'Reversed');
  if (select done_at from public.event_payout_settings where event_id = e2) is not null then raise exception 'DRYRUN FAIL reversal did not reopen'; end if;
  perform public.plan_payouts();
  if (select gross_cents from public.payouts where event_id = e2 and status = 'ready') <> 5600 then raise exception 'DRYRUN FAIL resend after reversal'; end if;

  -- Host H2 cancels an upcoming event with 2 paid orders (one paid before 056): paused, waiting payouts held,
  -- and owes the 2 booking fees plus the share already split to them for the old order.
  insert into public.orders (buyer_id, event_id, status, total_cents, booking_fee_cents, fee_cents, paid_at, paid_before_056)
    values (b, e5, 'paid', 20000 + public.booking_fee_cents(20000), public.booking_fee_cents(20000), 1000, now(), false),
           (b, e5, 'paid', 20000 + public.booking_fee_cents(20000), public.booking_fee_cents(20000), 1000, now(), true);
  perform set_config('request.jwt.claims', json_build_object('sub', h2, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', h2, 'role', 'authenticated')::text, true);
  if (select count(*) from public.cancel_event(e5)) <> 2 then raise exception 'DRYRUN FAIL cancel refunds'; end if;
  perform set_config('request.jwt.claims', '', true);
  select cents, reason into r from public.host_debts where host_id = h2 and event_id = e5;
  if r.cents <> 2 * public.booking_fee_cents(20000) + 19000 or r.reason not like '%card fees on the refunds and ticket money already paid%' then raise exception 'DRYRUN FAIL cancel debt %', r; end if;
  if (select count(*) from public.payout_log where host_id = h2 and what = 'debt' and admin_id is null) <> 1 then raise exception 'DRYRUN FAIL cancel debt not logged'; end if;
  if public.host_level_at(h2, now()) <> 'paused' then raise exception 'DRYRUN FAIL not paused after cancel'; end if;
  if exists (select 1 from public.payouts where host_id = h2 and status = 'ready') then raise exception 'DRYRUN FAIL ready payouts after pause'; end if;
  if (select count(*) from public.payout_log where host_id = h2 and what = 'level' and admin_id is null) <> 1 then raise exception 'DRYRUN FAIL pause not logged'; end if;
  if (select count(*) from public.claim_payouts()) <> 0 then raise exception 'DRYRUN FAIL paused host was paid'; end if;
  -- Admin clears: back to automatic; e4 stays held because the event itself is held
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.admin_set_host_level(h2, 'auto', 'Spoke to the Host; refunds done');
  perform set_config('request.jwt.claims', '', true);
  if public.host_level_at(h2, now()) <> 'trusted' then raise exception 'DRYRUN FAIL not trusted after clear'; end if;
  if (select status from public.payouts where event_id = e4) <> 'held' or (select hold_reason from public.payouts where event_id = e4) <> 'event_held' then raise exception 'DRYRUN FAIL e4 released by level change'; end if;
  if (select status from public.payouts where event_id = e2 and status <> 'failed' and part = 'final' order by created_at desc limit 1) <> 'ready' then raise exception 'DRYRUN FAIL e2 not ready after clear'; end if;

  -- Debt: R50 chargeback on H1, covered by waiting money (R190) -> not paused, taken from next payout
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.admin_add_debt(h1, e1, 5000, 'Chargeback on order 123');
  perform set_config('request.jwt.claims', '', true);
  if public.host_level_at(h1, now()) = 'paused' then raise exception 'DRYRUN FAIL paused although money waits'; end if;
  -- e1 final was already planned (ready, R190). Debt comes off the next payout: make a new event for H1.
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h1, 'Second night', now() - interval '4 days', now() - interval '3 days 1 hour', 'Hall', 'music', h1 || '/a.mp4', 'live') returning id into e5;
  insert into public.orders (buyer_id, event_id, status, total_cents, booking_fee_cents, fee_cents, paid_at)
    values (b, e5, 'paid', 20000 + public.booking_fee_cents(20000), public.booking_fee_cents(20000), 1000, now() - interval '5 days');
  perform public.plan_payouts();
  select gross_cents, debt_cents, net_cents into r from public.payouts where event_id = e5;
  if r.gross_cents <> 19000 or r.debt_cents <> 5000 or r.net_cents <> 14000 then raise exception 'DRYRUN FAIL debt not taken %', r; end if;
  if (select settled_at from public.host_debts where host_id = h1) is null then raise exception 'DRYRUN FAIL debt not settled'; end if;

  -- A big debt nothing can cover: paused; then the reserve covers what it can
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform public.admin_add_debt(h1, null, 100000, 'Chargebacks after payout');
  if public.host_level_at(h1, now()) <> 'paused' then raise exception 'DRYRUN FAIL not paused for debt'; end if;
  v := public.reserve_balance();
  if public.admin_cover_debt((select id from public.host_debts where host_id = h1 and settled_at is null), 'Written off') <> v then raise exception 'DRYRUN FAIL reserve cover'; end if;
  if public.reserve_balance() <> 0 then raise exception 'DRYRUN FAIL reserve not used'; end if;
  begin
    perform public.admin_cover_debt((select id from public.host_debts where host_id = h1 and settled_at is null), 'Again');
    raise exception 'DRYRUN FAIL empty reserve used';
  exception when sqlstate '22023' then null; end;
  -- reasons are required
  begin
    perform public.admin_hold_payout(e1, '');
    raise exception 'DRYRUN FAIL hold without reason';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.admin_set_payout_hours(e1, 4);
    raise exception 'DRYRUN FAIL 4 hours accepted';
  exception when sqlstate '22023' then null; end;
  j := public.admin_payouts();
  if jsonb_typeof(j -> 'events') <> 'array' or (j ->> 'reserve_cap_cents')::int <> 2000000 then raise exception 'DRYRUN FAIL overview %', j; end if;
  if jsonb_array_length(j -> 'log') < 6 then raise exception 'DRYRUN FAIL log too short %', j -> 'log'; end if;

  -- Not an Admin: refused
  perform set_config('request.jwt.claims', json_build_object('sub', h2, 'role', 'authenticated')::text, true);
  begin
    perform public.admin_set_payout_hours(e1, 3);
    raise exception 'DRYRUN FAIL host changed payout hours';
  exception when sqlstate '42501' then null; end;
  begin
    perform public.admin_payouts();
    raise exception 'DRYRUN FAIL host read admin payouts';
  exception when sqlstate '42501' then null; end;
  j := public.my_payouts();
  if j ->> 'level' <> 'trusted' or (j ->> 'bank_ready')::boolean is not true then raise exception 'DRYRUN FAIL my_payouts %', j; end if;
  if (select count(*) from jsonb_array_elements(j -> 'events')) < 3 then raise exception 'DRYRUN FAIL my events %', j; end if;
  if j::text like '%Complaints%' then raise exception 'DRYRUN FAIL Admin note shown to Host'; end if;

  -- The reserve stops at R20,000
  insert into public.reserve_entries (cents, reason) values (1999900, 'top up for test');
  insert into public.events (host_id, title, starts_at, ends_at, venue, category, clip_path, status)
    values (h2, 'Cap test', now() - interval '6 hours', now() - interval '2 hours', 'Hall', 'music', h2 || '/a.mp4', 'live') returning id into e5;
  insert into public.orders (buyer_id, event_id, status, total_cents, booking_fee_cents, fee_cents, paid_at)
    values (b, e5, 'paid', 1000000 + public.booking_fee_cents(1000000), public.booking_fee_cents(1000000), 50000, now());
  perform public.plan_payouts();
  if public.reserve_balance() <> 2000000 then raise exception 'DRYRUN FAIL reserve cap %', public.reserve_balance(); end if;

  raise exception 'DRYRUN OK: 056 applies cleanly and every payout check passed. Nothing was kept.';
end $dry$;
