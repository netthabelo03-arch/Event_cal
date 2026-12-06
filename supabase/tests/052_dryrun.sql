do $dry$
declare n integer;
begin
  execute $ddl$
-- 052: tickets sell until every one is gone (owner's decision, 6 Dec 2026).
-- Run once in the Supabase dashboard: SQL Editor, paste, Run. Safe to run again.
--
-- Before: sales stopped when 90% of a ticket type was sold (015).
-- Now: every ticket offered can be sold. What buyers are shown does not change
-- much: the "% sold" they see still stops at 90, and the next thing they see
-- is "Sold out", once the last ticket is gone. That part is in the app
-- (SHOWN_LIMIT in src/tickets/rules.js), not here.
--
-- start_order already asks sellable_tickets how many can be sold, so changing
-- this one function is the whole change in the database.

create or replace function public.sellable_tickets(p_quantity integer)
returns integer
language sql
immutable
set search_path = ''
as $$ select greatest(1, p_quantity); $$;

-- The to-do "Tell Hosts that sales stop at 90%" no longer applies.
delete from public.admin_tasks where ref = 'L5a';

$ddl$;
  if public.sellable_tickets(50) <> 50 or public.sellable_tickets(7) <> 7 or public.sellable_tickets(1) <> 1 then raise exception 'DRYRUN FAIL: not every ticket can be sold'; end if;
  select count(*) into n from public.admin_tasks where ref = 'L5a';
  if n <> 0 then raise exception 'DRYRUN FAIL: old to-do still there'; end if;
  select count(*) into n from public.admin_tasks;
  raise exception 'DRYRUN OK: every ticket can be sold; % to-do items remain', n;
end $dry$;