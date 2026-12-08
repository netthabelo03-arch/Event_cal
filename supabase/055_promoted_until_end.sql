-- 055: a boosted event stops being promoted the moment it ends, even if boost
-- days are left (owner's decision, 8 Dec 2026). Before, an event that had
-- ended still counted as promoted until its boost ran out, so search could
-- show it marked Promoted on the day it ended.
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.

create or replace function public.promoted_event_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct b.event_id
  from public.boosts b
    join public.events e on e.id = b.event_id
  where b.status = 'paid' and b.starts_at <= now() and b.ends_at > now()
    and e.status = 'live'
    and coalesce(e.ends_at, e.starts_at) > now();
$$;
revoke all on function public.promoted_event_ids() from public;
grant execute on function public.promoted_event_ids() to anon, authenticated;
