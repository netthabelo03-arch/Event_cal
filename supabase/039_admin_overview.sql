-- 039: the numbers on the Admin overview. Admins only.
--
-- admin_overview(p_days) gives, for the last p_days days (1 = today), in
-- Johannesburg time:
--   sales_cents       ticket money paid (without the card fee), not refunded
--   prev_sales_cents  the same for the p_days before that, to compare
--   fee_cents         plusespot's 5% on those sales
--   tickets_sold      tickets issued (a refunded ticket is deleted, so it drops out)
--   live_events       events live now that have not ended
--   listeners         people who played an artist's song (logged in, not their own)
--   plays_total       plays of live songs, all time (plays are not kept per day)
--   new_people, new_hosts, new_artists, new_goers   sign-ups
--   daily             [{day, cents}] one entry per day, oldest first
--   top_events        up to 5 coming events with the most tickets sold
-- Only totals: no buyer names, emails or bank details.

create or replace function public.admin_overview(p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(coalesce(p_days, 7), 1), 90);
  today date := (now() at time zone 'Africa/Johannesburg')::date;
  first_day date := today - (days - 1);
  since timestamptz := first_day::timestamp at time zone 'Africa/Johannesburg';
  prev_since timestamptz := (first_day - days)::timestamp at time zone 'Africa/Johannesburg';
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'admins_only' using errcode = '42501';
  end if;

  with paid as (
    select o.*, coalesce(o.paid_at, o.created_at) as at
      from public.orders o
     where o.status = 'paid' and o.refund_status is null
       and coalesce(o.paid_at, o.created_at) >= prev_since
  ),
  people as (
    select role, coalesce(also_artist, false) as also_artist from public.profiles where created_at >= since
  )
  select jsonb_build_object(
    'days', days,
    'sales_cents', coalesce((select sum(total_cents - booking_fee_cents) from paid where at >= since), 0),
    'prev_sales_cents', coalesce((select sum(total_cents - booking_fee_cents) from paid where at < since), 0),
    'fee_cents', coalesce((select sum(fee_cents) from paid where at >= since), 0),
    'tickets_sold', (select count(*) from public.tickets where created_at >= since),
    'live_events', (select count(*) from public.events
                     where status = 'live' and cancelled_at is null and coalesce(ends_at, starts_at) > now()),
    'listeners', (select count(distinct listener_id) from public.artist_listens where day >= first_day),
    'plays_total', coalesce((select sum(play_count) from public.tracks where status = 'live'), 0),
    'new_people', (select count(*) from people),
    'new_hosts', (select count(*) from people where role = 'host'),
    'new_artists', (select count(*) from people where role = 'artist' or also_artist),
    'new_goers', (select count(*) from people where role = 'goer'),
    'daily', (
      select jsonb_agg(jsonb_build_object('day', d::date, 'cents', coalesce(s.cents, 0)) order by d)
        from generate_series(first_day, today, interval '1 day') as d
        left join (
          select (at at time zone 'Africa/Johannesburg')::date as day, sum(total_cents - booking_fee_cents) as cents
            from paid where at >= since group by 1
        ) s on s.day = d::date
    ),
    'top_events', coalesce((
      select jsonb_agg(row_to_json(t) order by t.sold desc, t.starts_at)
        from (
          select e.id, e.title, e.starts_at, e.venue, e.host_name,
                 coalesce((select sum(tt.sold) from public.ticket_types tt where tt.event_id = e.id), 0) as sold,
                 coalesce((select sum(tt.quantity) from public.ticket_types tt where tt.event_id = e.id), 0) as capacity,
                 coalesce((select sum(o.total_cents - o.booking_fee_cents) from public.orders o
                            where o.event_id = e.id and o.status = 'paid' and o.refund_status is null), 0) as sales_cents
            from public.events e
           where e.status = 'live' and e.cancelled_at is null and coalesce(e.ends_at, e.starts_at) > now()
           order by sold desc, e.starts_at
           limit 5
        ) t
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_overview(integer) from public, anon;
grant execute on function public.admin_overview(integer) to authenticated;
