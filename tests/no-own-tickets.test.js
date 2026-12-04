// A Host cannot buy tickets to their own event (046, 5 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkoutErrorMessage } from '../src/tickets/rules.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('046: the database refuses an order from the event\'s own Host, before anything is held', () => {
  const sql = read('../supabase/046_no_own_tickets.sql');
  const check = sql.indexOf("raise exception 'own_event'");
  assert.ok(check > 0);
  assert.match(sql, /if exists \(select 1 from public\.events e where e\.id = p_event_id and e\.host_id = buyer\) then\s+raise exception 'own_event'/);
  assert.ok(check < sql.indexOf('insert into public.orders'), 'refused before an order is made');
  // Everything else is as in 022.
  const before = read('../supabase/022_sales_until_end.sql');
  const body = (text) => text.slice(text.indexOf('create or replace function public.start_order'), text.indexOf('grant execute on function public.start_order'));
  assert.equal(body(sql).replace(/  -- A Host does not buy[\s\S]*?end if;\n/, ''), body(before));
});

test('the event page tells the Host, and the refusal has its own words', () => {
  assert.match(read('../src/screens/detail.js'), /ticketsOnSale\(event, Date\.now\(\)\) && event\.host_id === viewerId\) \{/);
  assert.match(checkoutErrorMessage('own_event'), /Hosts cannot buy tickets to their own events/);
});
