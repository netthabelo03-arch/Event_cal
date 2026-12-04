-- 040: Finance for Admins: money received and money used.
--
-- Money received by plusespot: the 5% ticket fee on paid orders that were not
-- refunded (a refunded order earns nothing), and paid boosts.
-- Money used: running costs an Admin types in (admin_costs: Supabase, Brevo,
-- the domain, ...) and the card fees Paystack takes on boost payments
-- (an estimate: 2.9% + R1 + VAT, the same sum as booking_fee_cents).
-- Ticket money that goes to Hosts (Paystack splits it at checkout) and the
-- card fee buyers pay on tickets pass through: shown, but not plusespot's.
-- Only totals and items: no buyer names, emails or bank details.

create table if not exists public.admin_costs (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default ((now() at time zone 'Africa/Johannesburg')::date),
  what text not null check (char_length(what) between 1 and 80),
  category text not null default 'Other' check (category in ('Hosting', 'Email', 'Domain', 'Marketing', 'Legal', 'Other')),
  amount_cents integer not null check (amount_cents between 1 and 100000000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists admin_costs_spent_on on public.admin_costs (spent_on);
alter table public.admin_costs enable row level security;
revoke all on public.admin_costs from anon, authenticated;
grant select, insert, delete on public.admin_costs to authenticated;

drop policy if exists "Admins see costs" on public.admin_costs;
create policy "Admins see costs" on public.admin_costs for select to authenticated
  using ((select public.is_admin()));
drop policy if exists "Admins add costs" on public.admin_costs;
create policy "Admins add costs" on public.admin_costs for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists "Admins remove costs" on public.admin_costs;
create policy "Admins remove costs" on public.admin_costs for delete to authenticated
  using ((select public.is_admin()));

-- Received and used between two days (inclusive, Johannesburg time), the same
-- for the period before (to compare), the last 6 months, the events that
-- earned most, and every item newest first (at most 500).
create or replace function public.admin_finance(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  first_day date := least(p_from, p_to);
  last_day date := greatest(p_from, p_to);
  span integer;
  since timestamptz;
  until timestamptz;
  prev_since timestamptz;
  months_since timestamptz;
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'admins_only' using errcode = '42501';
  end if;
  if first_day is null or last_day - first_day > 400 then
    raise exception 'bad_period' using errcode = '22023';
  end if;
  span := last_day - first_day + 1;
  since := first_day::timestamp at time zone 'Africa/Johannesburg';
  until := (last_day + 1)::timestamp at time zone 'Africa/Johannesburg';
  prev_since := (first_day - span)::timestamp at time zone 'Africa/Johannesburg';
  months_since := (date_trunc('month', last_day::timestamp) - interval '5 months') at time zone 'Africa/Johannesburg';

  with
  orders as (
    select o.id, o.event_id, o.total_cents, o.booking_fee_cents, o.fee_cents,
           coalesce(o.paid_at, o.created_at) as at
      from public.orders o
     where o.status = 'paid' and o.refund_status is null
       and coalesce(o.paid_at, o.created_at) >= least(prev_since, months_since)
       and coalesce(o.paid_at, o.created_at) < until
  ),
  refunds as (
    select o.refund_cents, coalesce(o.refunded_at, o.refund_requested_at) as at
      from public.orders o
     where o.refund_status in ('pending', 'processed')
       and coalesce(o.refunded_at, o.refund_requested_at) >= since
       and coalesce(o.refunded_at, o.refund_requested_at) < until
  ),
  boosts as (
    select b.id, b.event_id, b.days, b.amount_cents, public.booking_fee_cents(b.amount_cents) as card_fee_cents,
           coalesce(b.paid_at, b.created_at) as at
      from public.boosts b
     where b.status = 'paid'
       and coalesce(b.paid_at, b.created_at) >= least(prev_since, months_since)
       and coalesce(b.paid_at, b.created_at) < until
  ),
  costs as (
    select c.id, c.what, c.category, c.amount_cents, c.spent_on,
           c.spent_on::timestamp at time zone 'Africa/Johannesburg' as at
      from public.admin_costs c
     where c.spent_on >= least(first_day - span, (date_trunc('month', last_day::timestamp) - interval '5 months')::date)
       and c.spent_on <= last_day
  ),
  -- Every item, signed: + received, - used.
  items as (
    select o.at, 'fee' as kind, o.event_id, o.fee_cents as cents, null::uuid as cost_id, null::text as what from orders o where o.fee_cents > 0
    union all
    select b.at, 'boost', b.event_id, b.amount_cents, null, b.days || (case when b.days = 1 then ' day' else ' days' end) from boosts b
    union all
    select b.at, 'card_fee', b.event_id, -b.card_fee_cents, null, null from boosts b
    union all
    select c.at, 'cost', null, -c.amount_cents, c.id, c.category || ' · ' || c.what from costs c
  ),
  now_items as (select * from items where at >= since and at < until),
  prev_items as (select * from items where at >= prev_since and at < since)
  select jsonb_build_object(
    'from', first_day, 'to', last_day,
    'received_cents', coalesce((select sum(cents) from now_items where cents > 0), 0),
    'used_cents', coalesce((select -sum(cents) from now_items where cents < 0), 0),
    'prev_kept_cents', coalesce((select sum(cents) from prev_items), 0),
    'ticket_fee_cents', coalesce((select sum(cents) from now_items where kind = 'fee'), 0),
    'boost_cents', coalesce((select sum(cents) from now_items where kind = 'boost'), 0),
    'boosts', (select count(*) from boosts where at >= since),
    'boosts_by_days', coalesce((select jsonb_object_agg(days, n) from (select days, count(*) as n from boosts where at >= since group by days) d), '{}'::jsonb),
    'boost_card_fee_cents', coalesce((select -sum(cents) from now_items where kind = 'card_fee'), 0),
    'cost_cents', coalesce((select -sum(cents) from now_items where kind = 'cost'), 0),
    'costs_by_category', coalesce((select jsonb_object_agg(category, cents) from (select category, sum(amount_cents) as cents from costs where at >= since group by category) c), '{}'::jsonb),
    'buyers_paid_cents', coalesce((select sum(total_cents) from orders where at >= since), 0),
    'card_fee_cents', coalesce((select sum(booking_fee_cents) from orders where at >= since), 0),
    'hosts_share_cents', coalesce((select sum(total_cents - booking_fee_cents - fee_cents) from orders where at >= since), 0),
    'orders', (select count(*) from orders where at >= since),
    'tickets', (select count(*) from public.tickets t where t.order_id in (select id from orders where at >= since)),
    'hosts', (select count(distinct e.host_id) from orders o join public.events e on e.id = o.event_id where o.at >= since),
    'refunded_cents', coalesce((select sum(refund_cents) from refunds), 0),
    'refunds', (select count(*) from refunds),
    'months', (
      select jsonb_agg(jsonb_build_object('month', m::date,
               'received_cents', coalesce((select sum(cents) from items i where i.cents > 0 and i.at >= m at time zone 'Africa/Johannesburg' and i.at < (m + interval '1 month') at time zone 'Africa/Johannesburg'), 0),
               'used_cents', coalesce((select -sum(cents) from items i where i.cents < 0 and i.at >= m at time zone 'Africa/Johannesburg' and i.at < (m + interval '1 month') at time zone 'Africa/Johannesburg'), 0)) order by m)
        from generate_series(date_trunc('month', last_day::timestamp) - interval '5 months', date_trunc('month', last_day::timestamp), interval '1 month') as m
    ),
    'top_events', coalesce((
      select jsonb_agg(row_to_json(t) order by t.cents desc)
        from (
          select e.id, e.title, sum(i.cents) as cents, bool_or(i.kind = 'boost') as boosted
            from now_items i join public.events e on e.id = i.event_id
           where i.cents > 0
           group by e.id, e.title
           order by sum(i.cents) desc
           limit 5
        ) t
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(row_to_json(t) order by t.at desc)
        from (
          select i.at, i.kind, i.cents, i.cost_id, i.what, e.title as event_title
            from now_items i left join public.events e on e.id = i.event_id
           order by i.at desc
           limit 500
        ) t
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_finance(date, date) from public, anon;
grant execute on function public.admin_finance(date, date) to authenticated;
