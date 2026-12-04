import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { periodRange, randsToCents, toCsv, rangeLabel, itemText } from '../src/admin/finance.js';

test('finance periods, from today', () => {
  assert.deepEqual(periodRange('month', '2026-12-04'), { from: '2026-12-01', to: '2026-12-04' });
  assert.deepEqual(periodRange('last', '2026-12-04'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(periodRange('last', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(periodRange('quarter', '2026-12-04'), { from: '2026-10-01', to: '2026-12-04' });
  assert.deepEqual(periodRange('year', '2026-12-04'), { from: '2026-01-01', to: '2026-12-04' });
  assert.equal(rangeLabel({ from: '2026-12-01', to: '2026-12-04' }), '1 – 4 December 2026');
});

test('amounts typed in rands', () => {
  assert.equal(randsToCents('450'), 45000);
  assert.equal(randsToCents('R1 250,50'), 125050);
  assert.equal(randsToCents('99.99'), 9999);
  assert.equal(randsToCents('0'), null);
  assert.equal(randsToCents('abc'), null);
  assert.equal(randsToCents('1.234'), null);
});

test('the download for an accountant', () => {
  const csv = toCsv([
    { at: '2026-12-04T12:02:00Z', kind: 'fee', cents: 3000, event_title: 'Amapiano Sundays' },
    { at: '2026-12-01T00:00:00+02:00', kind: 'cost', cents: -45000, what: 'Hosting · Supabase, monthly' },
  ]);
  assert.equal(csv, 'Date,Type,What,Amount (R)\n2026-12-04,Ticket fee,Amapiano Sundays,30.00\n2026-12-01,Cost,"Hosting · Supabase, monthly",-450.00');
  assert.equal(itemText({ kind: 'card_fee', event_title: 'Simba' }).what, 'Paystack, on a boost for Simba');
});

test('040: finance is for Admins only, and costs only Admins can add or remove', () => {
  const sql = readFileSync(new URL('../supabase/040_finance.sql', import.meta.url), 'utf8');
  assert.match(sql, /if not public\.is_admin\(\) then\n\s+raise exception 'admins_only'/);
  assert.match(sql, /revoke all on function public\.admin_finance\(date, date\) from public, anon;/);
  assert.match(sql, /create policy "Admins add costs" on public\.admin_costs for insert to authenticated\n\s+with check \(\(select public\.is_admin\(\)\)\);/);
  assert.match(sql, /o\.status = 'paid' and o\.refund_status is null/, 'a refunded order earns nothing');
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /email|buyer_id|account_last4/, 'no buyer or bank details');
});
