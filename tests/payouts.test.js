import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PAYOUT_HOURS, DEFAULT_PAYOUT_HOURS, PAYOUT_FINAL_DAYS, PAYOUT_FIRST_PCT, TRUSTED_AFTER_EVENTS, RESERVE_PCT, RESERVE_CAP_CENTS,
  money, payoutSteps, hostPayoutLine, levelText, payoutStatusText, logText, payoutErrorMessage,
} from '../src/rules/payouts.js';
import { randsTyped } from '../src/admin/payouts.js';
import { transferRequest, transferOutcome, transferResultFrom, recipientRequest, splitFor } from '../supabase/functions/release-payouts/paystack.js';
import { parseRoute, PROTECTED_SCREENS } from '../src/router.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const sql = read('../supabase/056_payouts_after_event.sql');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const END = '2026-12-20T20:00:00.000Z';
const fixed = (iso) => iso.slice(0, 16);

test('056: the app and the database use the same numbers', () => {
  assert.deepEqual(PAYOUT_HOURS, [1, 2, 3]);
  assert.equal(DEFAULT_PAYOUT_HOURS, 1, 'owner: start at 1 hour');
  assert.match(sql, /hours smallint not null default 1 check \(hours in \(1, 2, 3\)\)/);
  assert.match(sql, /function public\.payout_final_days\(\)[^;]+select 3;/);
  assert.equal(PAYOUT_FINAL_DAYS, 3);
  assert.match(sql, /function public\.payout_first_pct\(\)[^;]+select 80;/);
  assert.equal(PAYOUT_FIRST_PCT, 80);
  assert.match(sql, /function public\.trusted_after_events\(\)[^;]+select 2;/);
  assert.equal(TRUSTED_AFTER_EVENTS, 2);
  assert.match(sql, /function public\.reserve_pct\(\)[^;]+select 1;/);
  assert.equal(RESERVE_PCT, 1);
  assert.match(sql, /function public\.reserve_cap_cents\(\)[^;]+select 2000000;/);
  assert.equal(RESERVE_CAP_CENTS, 2_000_000, 'R20,000');
});

test('056: nobody is paid before the end; trusted 80% after 1-3 hours, everything else 3 days after', () => {
  const trusted = payoutSteps({ level: 'trusted', endsAt: END, hours: 1, owedCents: 19000 });
  assert.deepEqual(trusted.map((s) => [s.part, s.cents, s.at.getTime() - Date.parse(END)]), [['first', 15200, HOUR], ['final', 3800, 3 * DAY]]);
  assert.equal(payoutSteps({ level: 'trusted', endsAt: END, hours: 3, owedCents: 19000 })[0].at.getTime() - Date.parse(END), 3 * HOUR);
  assert.equal(payoutSteps({ level: 'trusted', endsAt: END, hours: 9, owedCents: 100 })[0].at.getTime() - Date.parse(END), HOUR, 'anything but 1-3 is 1');
  // Rounds down like the database (owed * 80 / 100 in whole cents); the final part takes the rest.
  assert.deepEqual(payoutSteps({ level: 'trusted', endsAt: END, owedCents: 999 }).map((s) => s.cents), [799, 200]);
  for (const level of ['new', 'paused', undefined]) {
    const steps = payoutSteps({ level, endsAt: END, owedCents: 19000 });
    assert.deepEqual(steps.map((s) => [s.part, s.cents, s.at.getTime() - Date.parse(END)]), [['final', 19000, 3 * DAY]], String(level));
  }
  for (const s of [...trusted, ...payoutSteps({ level: 'new', endsAt: END, owedCents: 1 })]) assert.ok(s.at.getTime() > Date.parse(END), 'every payment is after the end');
});

test('056: what a Host reads under their event', () => {
  const base = { level: 'trusted', ends_at: END, hours: 1, held: false, owed_cents: 19000, paid_cents: 0, debt_cents: 0, sending_cents: 0, done: false };
  const before = Date.parse(END) - DAY;
  assert.equal(hostPayoutLine({ ...base }, before, fixed).text, 'Your R190 so far is paid after the event: R152 about 1 hour after it ends, R38 3 days after (2026-12-23T20:00).');
  assert.equal(hostPayoutLine({ ...base, hours: 2 }, before, fixed).text, 'Your R190 so far is paid after the event: R152 about 2 hours after it ends, R38 3 days after (2026-12-23T20:00).');
  assert.equal(hostPayoutLine({ ...base, level: 'new' }, before, fixed).text, 'Your R190 so far is paid 3 days after the event ends (2026-12-23T20:00).');
  const after = Date.parse(END) + 2 * HOUR;
  assert.equal(hostPayoutLine({ ...base, paid_cents: 15200 }, after, fixed).text, 'R152 paid · R38 on 2026-12-23T20:00.');
  assert.equal(hostPayoutLine({ ...base, sending_cents: 15200 }, after, fixed).text, 'R152 on its way to your bank · R38 on 2026-12-23T20:00.');
  assert.deepEqual(hostPayoutLine({ ...base, paid_cents: 14000, debt_cents: 5000, done: true }, after, fixed), { text: 'Paid: R140 to your bank (R50 went to what you owed plusespot).', tone: 'ok' });
  assert.equal(hostPayoutLine({ ...base, held: true }, after, fixed).tone, 'warn');
  assert.match(hostPayoutLine({ ...base, held: true }, after, fixed).text, /on hold while plusespot checks/);
  assert.match(hostPayoutLine({ ...base, level: 'paused' }, after, fixed).text, /paused until plusespot has spoken to you/);
  assert.equal(hostPayoutLine({ ...base, owed_cents: 0 }, after, fixed), null, 'no sales: no line');
  assert.equal(hostPayoutLine(null), null);
  assert.equal(money(152050), 'R1 520.50');
  assert.match(levelText('new'), /3 days after each event ends/);
  assert.match(levelText('trusted'), /80% soon after each event ends/);
});

test('056: Admin labels, log lines and errors', () => {
  assert.equal(payoutStatusText('held', 'event_held'), 'Held by an Admin');
  assert.equal(payoutStatusText('held', 'too_many_failures'), 'Waiting: 3 transfers failed');
  assert.equal(payoutStatusText('sending'), 'Sent to Paystack');
  assert.equal(logText({ automatic: true, what: 'level', old_value: 'trusted', new_value: 'paused', title: 'Gig', host_name: 'Sipho', reason: 'Cancelled an event: Gig' }),
    'Automatic: Host level Trusted → Paused (Gig · Sipho). “Cancelled an event: Gig”');
  assert.equal(logText({ admin_name: 'Thabelo', what: 'hours', old_value: '1', new_value: '3', title: 'Gig' }), 'Thabelo: payout 1 → 3 hours after the end (Gig)');
  assert.match(payoutErrorMessage('reason_needed'), /short reason/);
  assert.equal(randsTyped('R1 250.50'), 125050);
  assert.equal(randsTyped('250'), 25000);
  assert.equal(randsTyped('-5'), null);
  assert.equal(randsTyped('abc'), null);
});

test('056: Paystack transfers: the payout id is the reference, and an unclear answer is never sent twice', () => {
  const id = '6efdb757-cce5-4ff8-8c3c-7a79936e58c0';
  assert.deepEqual(transferRequest({ payout_id: id, net_cents: 15200, recipient_code: 'RCP_abc123', event_title: 'Jazz  night' }),
    { source: 'balance', amount: 15200, currency: 'ZAR', recipient: 'RCP_abc123', reference: id, reason: 'plusespot payout: Jazz night' });
  assert.throws(() => transferRequest({ payout_id: id, net_cents: 0, recipient_code: 'RCP_a' }), /bad_amount/);
  assert.throws(() => transferRequest({ payout_id: 'x', net_cents: 1, recipient_code: 'RCP_a' }), /bad_payout/);
  assert.throws(() => transferRequest({ payout_id: id, net_cents: 1, recipient_code: 'ACCT_a' }), /bad_recipient/);
  assert.equal(transferOutcome('success'), 'paid');
  assert.equal(transferOutcome('reversed'), 'failed');
  for (const unclear of ['pending', 'otp', 'received', 'queued', undefined]) assert.equal(transferOutcome(unclear), 'pending', String(unclear));
  assert.deepEqual(transferResultFrom({ event: 'transfer.success', data: { reference: id, transfer_code: 'TRF_1' } }), { payoutId: id, result: 'paid', transferCode: 'TRF_1', failure: null });
  assert.equal(transferResultFrom({ event: 'transfer.reversed', data: { reference: id } }).failure, 'Reversed by the bank');
  assert.equal(transferResultFrom({ event: 'transfer.failed', data: { reference: 'not-ours' } }), null);
  assert.equal(transferResultFrom({ event: 'charge.success', data: { reference: id } }), null);
  assert.deepEqual(recipientRequest({ bank_code: '051001', account_number: '0123456789', business_name: 'Jazz Co' }),
    { type: 'basa', name: 'Jazz Co', account_number: '0123456789', bank_code: '051001', currency: 'ZAR' });
  assert.deepEqual(splitFor({ fee_cents: 1, booking_fee_cents: 1 }, 'ACCT_x'), {});
  const helpers = read('../supabase/functions/checkout/paystack.js');
  assert.equal(read('../supabase/functions/paystack-webhook/paystack.js'), helpers, 'the webhook has the same helpers');
  assert.equal(read('../supabase/functions/release-payouts/paystack.js'), helpers, 'release-payouts has the same helpers');
});

test('056: release-payouts plans, checks stale transfers, then sends; it never resends on an unclear answer', () => {
  const fn = read('../supabase/functions/release-payouts/index.ts');
  assert.match(fn, /withSupabase\(\{ auth: 'secret' \}/, 'only pg_cron with the secret key');
  const plan = fn.indexOf("db.rpc('plan_payouts')");
  const stale = fn.indexOf("db.rpc('stale_payouts')");
  const claim = fn.indexOf("db.rpc('claim_payouts'");
  assert.ok(plan > 0 && plan < stale && stale < claim, 'plan, check, then send');
  assert.match(fn, /\/transfer\/verify\//);
  assert.match(fn, /answer\.httpStatus === 404[\s\S]{0,200}p_result: 'failed'/, 'only "Paystack never made it" turns a lost transfer into failed');
  assert.match(fn, /catch \(problem\) \{\n\s+\/\/ No answer at all[^\n]*\n\s+result\.pending \+= 1;/, 'a network error leaves it sending');
  assert.match(fn, /answer\.httpStatus >= 400 && answer\.httpStatus < 500\) \{\n\s+\/\/ Paystack refused it/);
  assert.match(fn, /p_need_bank: mode === 'paystack'/);
  const webhook = read('../supabase/functions/paystack-webhook/index.ts');
  assert.match(webhook, /transferResultFrom\(event\)[\s\S]{0,200}rpc\('record_payout'/);
  const schedule = read('../supabase/057_schedule_payouts.sql');
  assert.match(schedule, /cron\.schedule\(\n\s+'release-payouts',\n\s+'\*\/15 \* \* \* \*'/);
});

test('056: the database rules: after the end only, Admin-only controls, nothing readable directly', () => {
  // Orders paid before 056 were split at the sale: never paid again.
  assert.match(sql, /update public\.orders set paid_before_056 = true where status = 'paid';/);
  assert.match(sql, /where o\.event_id = p_event_id and o\.status = 'paid' and not o\.paid_before_056;/);
  // Only ended events, after their hours; new and paused wait for 3 days; trusted 80% first.
  assert.match(sql, /and ev\.ends_at \+ make_interval\(hours => s\.hours\) <= now\(\)/);
  assert.match(sql, /if now\(\) >= e\.ends_at \+ make_interval\(days => public\.payout_final_days\(\)\) then\n\s+target := owed;\n\s+elsif lvl = 'trusted' then\n\s+target := owed \* public\.payout_first_pct\(\) \/ 100;\n\s+else\n\s+target := 0;/);
  assert.match(sql, /if not pg_try_advisory_xact_lock\(56056\) then return 0; end if;/, 'one run at a time');
  // Trusted counts only events that ended before this one.
  assert.match(sql, /e\.host_id = p_host_id and e\.status = 'live' and e\.ends_at < p_at\) >= public\.trusted_after_events\(\)/);
  // A cancelling Host is paused and owes the card fees on the refunds (plus any share already split to them before 056).
  assert.match(sql, /select coalesce\(sum\(o\.booking_fee_cents\), 0\),\n\s+coalesce\(sum\(o\.total_cents - o\.booking_fee_cents - o\.fee_cents\) filter \(where o\.paid_before_056\), 0\)/);
  assert.match(sql, /insert into public\.host_debts \(host_id, event_id, cents, reason, created_by\) values \(new\.host_id, new\.id, owed, why, null\);/);
  assert.match(sql, /create trigger events_pause_host_on_cancel after update of status on public\.events/);
  // Paid only from "sending": a failed payout may already have been replaced.
  assert.match(sql, /if p_result = 'paid' then\n\s+-- Only from sending[^\n]*\n\s+if p\.status <> 'sending' then return 'ignored'; end if;/);
  for (const table of ['event_payout_settings', 'host_levels', 'host_debts', 'payouts', 'reserve_entries', 'payout_log']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;\\nrevoke all on table public\\.${table} from anon, authenticated;`), table);
  }
  for (const fn of ['plan_payouts()', 'claim_payouts(boolean)', 'stale_payouts()', 'record_payout(uuid, text, text, text)']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn.replace(/[()]/g, '\\$&')} from public, anon, authenticated;\\ngrant execute on function public\\.${fn.replace(/[()]/g, '\\$&')} to service_role;`), fn);
  }
  for (const fn of ['admin_set_payout_hours', 'admin_hold_payout', 'admin_release_payout', 'admin_set_host_level', 'admin_add_debt', 'admin_cover_debt', 'admin_payouts']) {
    const body = sql.slice(sql.indexOf(`function public.${fn}(`), sql.indexOf('$$;', sql.indexOf(`function public.${fn}(`)));
    assert.match(body, /perform public\.must_be_admin\(\);/, `${fn} checks for an Admin`);
  }
  for (const fn of ['admin_hold_payout', 'admin_release_payout', 'admin_set_host_level', 'admin_add_debt', 'admin_cover_debt']) {
    const body = sql.slice(sql.indexOf(`function public.${fn}(`), sql.indexOf('$$;', sql.indexOf(`function public.${fn}(`)));
    assert.match(body, /public\.clean_reason\(p_reason\)/, `${fn} needs a reason`);
    assert.match(body, /insert into public\.payout_log/, `${fn} is logged`);
  }
  // The Host's view leaves out the Admin's hold note.
  const mine = sql.slice(sql.indexOf('function public.my_payouts()'));
  assert.doesNotMatch(mine.slice(0, mine.indexOf('$$;', mine.indexOf('as $$') + 5)), /hold_reason/);
});

test('056: screens: Admin Payouts is protected and linked; Hosts read when they are paid', () => {
  assert.equal(parseRoute('#/admin-payouts').screen, 'admin-payouts');
  assert.ok(PROTECTED_SCREENS.includes('admin-payouts'));
  assert.match(read('../src/usermenu.js'), /\{ href: '#\/admin-payouts', text: 'Payouts' \}/);
  const admin = read('../src/screens/adminpayouts.js');
  assert.match(admin, /if \(!admin\) return \[bar, title, el\('p', \{ class: 'notice', text: 'This page is for admins only\.' \}\)\];/);
  for (const call of ['setPayoutHours', 'holdPayout', 'releasePayout', 'setHostLevel', 'addDebt', 'coverDebt']) assert.ok(admin.includes(`await ${call}(`), call);
  const mine = read('../src/screens/myevents.js');
  assert.match(mine, /hostPayoutLine\(pay\)/);
  assert.match(mine, /As the Host you are responsible for paying every buyer back[^']*you owe plusespot the card fees on those refunds/);
  assert.match(read('../src/screens/newevent.js'), /as the Host you are responsible for paying them back, not plusespot/);
  assert.match(read('../src/screens/payouts.js'), /after each event ends, never before/);
  assert.match(read('../src/screens/legal.js'), /No Host is paid before their event ends\./);
});
