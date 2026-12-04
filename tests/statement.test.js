import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statementSheets, statementWorkbook } from '../src/admin/statement.js';
import { zipStored, col, excelDate } from '../src/admin/xlsx.js';

const f = {
  from: '2026-12-01', to: '2026-12-04', received_cents: 28000, used_cents: 120872, ticket_fee_cents: 3000, boost_cents: 25000, boosts: 1,
  boost_card_fee_cents: 872, cost_cents: 120000, costs_by_category: { Hosting: 120000 }, buyers_paid_cents: 8395, card_fee_cents: 395,
  hosts_share_cents: 5000, orders: 1, tickets: 2, hosts: 1, refunded_cents: 0, refunds: 0,
  items: [
    { at: '2026-12-04T12:02:00Z', kind: 'fee', cents: 3000, event_title: 'Amapiano Sundays' },
    { at: '2026-12-04T09:40:00Z', kind: 'boost', cents: 25000, what: '7 days', event_title: 'Simba' },
    { at: '2026-12-04T09:40:00Z', kind: 'card_fee', cents: -872, event_title: 'Simba' },
    { at: '2026-11-30T22:00:00Z', kind: 'cost', cents: -120000, cost_id: 'c1', what: 'Supabase monthly plan' },
  ],
};

test('the statement: Summary with formulas, Income, Expenses, All transactions with a running balance, Notes', () => {
  const sheets = statementSheets(f, '2026-12-04');
  assert.deepEqual(sheets.map((sheet) => sheet.name), ['Summary', 'Income', 'Expenses', 'All transactions', 'Notes']);
  const summary = sheets[0].rows;
  const find = (label) => summary.find((row) => (row[0]?.v ?? row[0]) === label);
  assert.equal(find('Total income')[1].f, 'SUM(B6:B7)');
  assert.equal(find('Total income')[1].v, 280);
  assert.equal(find('Total expenses')[1].f, 'SUM(B11:B12)');
  assert.equal(find('NET (income less expenses)')[1].f, 'B8-B13');
  assert.equal(find('NET (income less expenses)')[1].v, -928.72);
  assert.ok(find('Paid by ticket buyers'), 'ticket money handled is shown, apart from income');
  const income = sheets[1].rows;
  assert.equal(income.length, 4, 'heading, 2 items, total');
  assert.equal(income.at(-1)[4].f, 'SUM(E2:E3)');
  const all = sheets[3].rows;
  assert.equal(all[1][0].d, '2026-12-01', 'oldest first, in South African time');
  assert.equal(all[1][6].f, 'E2-F2');
  assert.equal(all[2][6].f, 'G2+E3-F3');
  assert.equal(all.at(-1)[6].v, -928.72);
});

test('the .xlsx file is a valid zip with the five sheets', () => {
  const bytes = statementWorkbook(f, '2026-12-04');
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4], 'starts like a zip');
  const text = new TextDecoder('latin1').decode(bytes);
  for (const name of ['xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet5.xml', '[Content_Types].xml']) assert.ok(text.includes(name), name);
  assert.ok(text.includes('sheet name="All transactions"'));
  assert.ok(text.includes('&quot;R&quot;#,##0.00'), 'rand money format');
  assert.ok(text.includes('orientation="landscape"'), 'prints landscape, one page wide');
  const end = bytes.slice(-22);
  assert.deepEqual([...end.slice(0, 4)], [0x50, 0x4b, 5, 6], 'ends with the zip directory');
});

test('zip and cell helpers', () => {
  const bytes = zipStored({ 'a.txt': 'hello' });
  assert.equal(bytes.length, 30 + 5 + 5 + 46 + 5 + 22);
  assert.equal(col(0), 'A');
  assert.equal(col(25), 'Z');
  assert.equal(col(26), 'AA');
  assert.equal(excelDate('2026-12-04'), 46360);
});
