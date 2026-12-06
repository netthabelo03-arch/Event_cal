import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  SELL_LIMIT, SHOWN_LIMIT, sellable, percentSold, eventSales, eventSalesLabel, salesStep, shareOfSellable, SALES_STEPS, meterPercent, salesTone, earlyWords, ticketTone,
  MAX_PER_ORDER, formatRand, parseRand, checkTicketTypes, remaining, availabilityLabel, cartSummary, maxFor, buyLabel, checkoutErrorMessage,
} from '../src/tickets/rules.js';
import { verifySignature, paidOrderFrom, isOrderId, returnUrl, paymentMode } from '../supabase/functions/paystack-webhook/paystack.js';
import { readFileSync } from 'node:fs';

test('prices are shown the South African way', () => {
  assert.equal(formatRand(0), 'Free');
  assert.equal(formatRand(15000), 'R150');
  assert.equal(formatRand(15050), 'R150.50');
  assert.equal(formatRand(150000), 'R1 500');
  assert.equal(formatRand(123456789), 'R1 234 567.89');
  assert.equal(formatRand(-1), '');
  assert.equal(formatRand(1.5), '');
});

test('prices typed by hosts are read in cents', () => {
  const cases = { 150: 15000, '150': 15000, '150.5': 15050, '150.50': 15050, '150,50': 15050, R150: 15000, 'r 150': 15000, '1 500': 150000, '0': 0, ' 99.99 ': 9999 };
  for (const [typed, cents] of Object.entries(cases)) assert.equal(parseRand(typed), cents, typed);
  for (const bad of ['', 'free', '-5', '1.234', '1e3', '12.3.4', null, undefined, 'R']) assert.equal(parseRand(bad), null, String(bad));
});

test('a host\'s ticket types are checked row by row', () => {
  const good = checkTicketTypes([{ name: 'General', price: '150', quantity: '200' }, { name: 'VIP', price: '350.00', quantity: '40' }, { name: 'Kids', price: '0', quantity: '10' }]);
  assert.equal(good.ok, true);
  assert.deepEqual(good.types, [
    { name: 'General', price_cents: 15000, quantity: 200, position: 0 },
    { name: 'VIP', price_cents: 35000, quantity: 40, position: 1 },
    { name: 'Kids', price_cents: 0, quantity: 10, position: 2 },
  ]);
  const bad = checkTicketTypes([
    { name: '', price: '1', quantity: '1' },
    { name: 'General', price: 'abc', quantity: '1' },
    { name: 'A', price: '1', quantity: '0' },
    { name: 'A', price: '1', quantity: '5' },
    { name: 'B', price: '100001', quantity: '5' },
    { name: 'C', price: '5', quantity: '2.5' },
  ]);
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /name/);
  assert.match(bad.errors[1], /price/);
  assert.match(bad.errors[2], /how many/);
  assert.match(bad.errors[3], /same name/);
  assert.match(bad.errors[4], /highest price/);
  assert.match(bad.errors[5], /how many/);
});

test('no ticket types is allowed; more than ten is not', () => {
  assert.deepEqual(checkTicketTypes([]), { ok: true, errors: [], types: [] });
  const eleven = Array.from({ length: 11 }, (_, i) => ({ name: `T${i}`, price: '10', quantity: '1' }));
  assert.equal(checkTicketTypes(eleven).ok, false);
});

const GENERAL = { id: 'g', price_cents: 15000, quantity: 200, sold: 0 };
const VIP = { id: 'v', price_cents: 35000, quantity: 40, sold: 33 };
const GONE = { id: 'x', price_cents: 1000, quantity: 5, sold: 5 };

test('what is left of each ticket type', () => {
  // Every ticket can be sold (it was 90% until 6 Dec 2026).
  assert.equal(remaining(GENERAL), 200);
  assert.equal(remaining({ ...GONE, sold: 7 }), 0);
  assert.equal(availabilityLabel(GENERAL), 'Tickets available', 'no number under 75%');
  assert.equal(availabilityLabel(VIP), '75% sold', '33 of 40 is 82%: the 75% step');
  assert.equal(availabilityLabel(GONE), 'Sold out');
});

test('the buyer\'s total adds up and skips types not chosen', () => {
  assert.deepEqual(cartSummary([GENERAL, VIP, GONE], { g: 2, v: 1 }), {
    items: [{ ticket_type_id: 'g', quantity: 2 }, { ticket_type_id: 'v', quantity: 1 }],
    count: 3,
    totalCents: 65000,
  });
  assert.deepEqual(cartSummary([GENERAL], {}), { items: [], count: 0, totalCents: 0 });
  assert.deepEqual(cartSummary([GENERAL], { g: 'lots' }), { items: [], count: 0, totalCents: 0 });
});

test('a buyer cannot pick more than is left or more than ten in all', () => {
  assert.equal(MAX_PER_ORDER, 10);
  assert.equal(maxFor(GENERAL, {}), 10);
  assert.equal(maxFor(VIP, {}), 7);
  assert.equal(maxFor(GENERAL, { v: 3 }), 7);
  assert.equal(maxFor(GENERAL, { g: 4, v: 3 }), 7);
  assert.equal(maxFor(VIP, { g: 6 }), 4);
  assert.equal(maxFor(GONE, {}), 0);
});

test('the buy button says what will happen', () => {
  assert.equal(buyLabel(0, 0), 'Choose your tickets');
  assert.equal(buyLabel(1, 15000), 'Buy 1 ticket · R150');
  assert.equal(buyLabel(3, 65000), 'Buy 3 tickets · R650');
  assert.equal(buyLabel(2, 0), 'Get 2 free tickets');
});

test('checkout problems get a clear sentence', () => {
  assert.match(checkoutErrorMessage('sold_out'), /not enough/);
  assert.match(checkoutErrorMessage('Database error: event_not_on_sale'), /no longer on sale/);
  assert.match(checkoutErrorMessage('payments_not_set_up'), /not switched on/);
  assert.match(checkoutErrorMessage(undefined), /could not be started/);
});

const SECRET = 'sk_test_example';
const BODY = JSON.stringify({ event: 'charge.success', data: { reference: '3f2c1a9e-8b7d-4c6a-9e5f-0a1b2c3d4e5f', amount: 30000, currency: 'ZAR', status: 'success' } });
const SIGN = (body, key = SECRET) => createHmac('sha512', key).update(body).digest('hex');

test('a webhook signed with the secret key is accepted', async () => {
  assert.equal(await verifySignature(BODY, SIGN(BODY), SECRET), true);
  assert.equal(await verifySignature(BODY, SIGN(BODY).toUpperCase(), SECRET), true);
});

test('a webhook that is unsigned, wrongly signed or changed is refused', async () => {
  assert.equal(await verifySignature(BODY, null, SECRET), false);
  assert.equal(await verifySignature(BODY, 'abc', SECRET), false);
  assert.equal(await verifySignature(BODY, SIGN(BODY, 'sk_test_other'), SECRET), false);
  assert.equal(await verifySignature(BODY.replace('30000', '1'), SIGN(BODY), SECRET), false);
  assert.equal(await verifySignature(BODY, SIGN(BODY), ''), false);
});

test('only successful rand payments for our orders count', () => {
  const data = JSON.parse(BODY).data;
  assert.deepEqual(paidOrderFrom(data), { orderId: data.reference, amountCents: 30000 });
  assert.equal(paidOrderFrom({ ...data, status: 'failed' }), null);
  assert.equal(paidOrderFrom({ ...data, currency: 'NGN' }), null);
  assert.equal(paidOrderFrom({ ...data, reference: 'T123456' }), null);
  assert.equal(paidOrderFrom({ ...data, amount: '30000' }), null);
  assert.equal(paidOrderFrom(null), null);
  assert.equal(isOrderId('nope'), false);
});

test('Paystack sends the buyer back to the order on the app', () => {
  const id = '3f2c1a9e-8b7d-4c6a-9e5f-0a1b2c3d4e5f';
  for (const app of ['https://netthabelo03-arch.github.io/Event_cal/', 'https://netthabelo03-arch.github.io/Event_cal', 'https://netthabelo03-arch.github.io/Event_cal/#/feed']) {
    assert.equal(returnUrl(app, id), `https://netthabelo03-arch.github.io/Event_cal/?order=${id}`);
  }
});

test('both payment functions use the same Paystack helpers', () => {
  assert.equal(
    readFileSync(new URL('../supabase/functions/checkout/paystack.js', import.meta.url), 'utf8'),
    readFileSync(new URL('../supabase/functions/paystack-webhook/paystack.js', import.meta.url), 'utf8'),
  );
});

test('payment mode: Paystack when its key is set, demo only when asked, otherwise off', () => {
  const envOf = (values) => (name) => values[name] ?? '';
  assert.equal(paymentMode(envOf({ PAYSTACK_SECRET_KEY: 'sk_test_x', PAYMENTS_MODE: 'demo' })), 'paystack');
  assert.equal(paymentMode(envOf({ PAYMENTS_MODE: 'demo' })), 'demo');
  assert.equal(paymentMode(envOf({ PAYMENTS_MODE: ' Demo ' })), 'demo');
  assert.equal(paymentMode(envOf({ PAYMENTS_MODE: 'yes' })), 'off');
  assert.equal(paymentMode(envOf({})), 'off');
});

test('every ticket can be sold, and the percentage shown never goes above 90', () => {
  assert.equal(SELL_LIMIT, 1);
  assert.equal(SHOWN_LIMIT, 0.9);
  assert.equal(sellable({ quantity: 50 }), 50);
  assert.equal(sellable({ quantity: 7 }), 7);
  assert.equal(sellable({ quantity: 1 }), 1);
  const fifty = { quantity: 50, sold: 0 };
  assert.equal(availabilityLabel({ ...fifty, sold: 10 }), 'Tickets available');
  assert.equal(availabilityLabel({ ...fifty, sold: 45 }), '90% sold');
  assert.equal(remaining({ ...fifty, sold: 45 }), 5, 'at 90% the last five are still on sale');
  assert.equal(availabilityLabel({ ...fifty, sold: 49 }), '90% sold', '98% sold still reads 90%');
  assert.equal(remaining({ ...fifty, sold: 49 }), 1);
  assert.equal(availabilityLabel({ ...fifty, sold: 50 }), 'Sold out', 'only when the last ticket is gone');
  assert.equal(percentSold({ quantity: 50, sold: 49 }), 90, 'never above 90');
  assert.equal(percentSold({ quantity: 0, sold: 0 }), 0);
});

test('sales for a whole event, over all its ticket types', () => {
  assert.equal(eventSales([]), null);
  assert.equal(eventSales(null), null);
  assert.deepEqual(eventSales([{ quantity: 50, sold: 10 }, { quantity: 50, sold: 30 }]), { percent: 40, soldOut: false });
  assert.deepEqual(eventSales([{ quantity: 50, sold: 45 }, { quantity: 10, sold: 9 }]), { percent: 90, soldOut: false }, 'six tickets are still on sale');
  assert.deepEqual(eventSales([{ quantity: 50, sold: 49 }, { quantity: 10, sold: 10 }]), { percent: 90, soldOut: false }, '98% sold shows as 90');
  assert.deepEqual(eventSales([{ quantity: 50, sold: 50 }, { quantity: 10, sold: 10 }]), { percent: 100, soldOut: true });
  assert.equal(eventSalesLabel({ percent: 40, soldOut: false }), 'Tickets available');
  assert.equal(eventSalesLabel({ percent: 50, soldOut: false }), 'Selling fast');
  assert.equal(eventSalesLabel({ percent: 74, soldOut: false }), 'Selling fast');
  assert.equal(eventSalesLabel({ percent: 75, soldOut: false }), '75% of tickets sold');
  assert.equal(eventSalesLabel({ percent: 90, soldOut: false }), '90% of tickets sold');
  assert.equal(eventSalesLabel({ percent: 100, soldOut: true }), 'Sold out');
  assert.equal(eventSalesLabel(null), '');
});

test('the database sells every ticket too (052), through the one function start_order asks', () => {
  const now = readFileSync(new URL('../supabase/052_sell_to_sold_out.sql', import.meta.url), 'utf8');
  assert.match(now, /create or replace function public\.sellable_tickets\(p_quantity integer\)[\s\S]*as \$\$ select greatest\(1, p_quantity\); \$\$;/);
  assert.doesNotMatch(now.replace(/--.*$/gm, ''), /0\.9/, 'no 90% limit left');
  assert.match(now, /delete from public\.admin_tasks where ref = 'L5a';/, 'the to-do about the 90% limit goes');
  const order = readFileSync(new URL('../supabase/050_stalls.sql', import.meta.url), 'utf8');
  assert.match(order, /public\.sellable_tickets\(tt\.quantity\) - tt\.sold - held < wanted/, 'start_order still asks sellable_tickets');
});

test('the reminders job counts sales exactly as the app does, and words each milestone', async () => {
  const job = await import('../supabase/functions/send-reminders/schedule.js');
  const cases = [[], [{ quantity: 50, sold: 10 }], [{ quantity: 50, sold: 25 }], [{ quantity: 50, sold: 38 }], [{ quantity: 50, sold: 45 }], [{ quantity: 50, sold: 50 }],
    [{ quantity: 7, sold: 6 }, { quantity: 100, sold: 20 }], [{ quantity: 1, sold: 1 }], [{ quantity: 200, sold: 179 }], [{ quantity: 200, sold: 199 }]];
  for (const types of cases) assert.deepEqual(job.eventSales(types), eventSales(types), JSON.stringify(types));
  assert.equal(job.SELL_LIMIT, SELL_LIMIT);
  assert.equal(job.salesMilestone(null), 0);
  assert.equal(job.SHOWN_LIMIT, SHOWN_LIMIT);
  assert.equal(job.salesMilestone({ percent: 50, soldOut: false }), 0, 'no alert at 50%');
  assert.equal(job.salesMilestone({ percent: 74, soldOut: false }), 0);
  assert.equal(job.salesMilestone({ percent: 75, soldOut: false }), 75);
  assert.equal(job.salesMilestone({ percent: 85, soldOut: false }), 85);
  assert.equal(job.salesMilestone({ percent: 89, soldOut: false }), 85);
  assert.equal(job.salesMilestone({ percent: 90, soldOut: false }), 90, 'the last alert before sold out');
  assert.equal(job.salesMilestone({ percent: 100, soldOut: true }), 100);
  assert.deepEqual(job.SALES_MILESTONES, [75, 85, 90, 100]);
  const event = { id: 'e1', title: 'Rambo' };
  assert.deepEqual(job.salesNotice(event, 75, false, 'https://x.test/app/'), { title: 'Rambo: 75% of tickets sold', body: 'Get your ticket before it sells out.', url: 'https://x.test/app/#/event/e1' });
  assert.equal(job.salesNotice(event, 90, false, '').title, 'Rambo: 90% of tickets sold');
  assert.match(job.salesNotice(event, 85, true, '').body, /Your ticket is safe in My tickets/);
  assert.equal(job.salesNotice(event, 100, true, '').title, 'Rambo is sold out');
  assert.match(job.salesNotice(event, 100, false, '').body, /All tickets are gone/);
  assert.match(job.salesEmail({ id: 'e1', title: '<b>x</b>' }, 85, false, '').html, /&lt;b&gt;x&lt;\/b&gt;: 85% of tickets sold/);
});

test('My tickets puts each event in its own folder', async () => {
  const { ticketFolders, folderCount } = await import('../src/screens/tickets.js');
  const rambo = { id: 'e-r', title: 'Rambo', starts_at: '2026-12-04T00:31:00Z' };
  const octane = { id: 'e-o', title: 'Octane summit', starts_at: '2026-12-10T16:19:00Z' };
  const t = (code, event, type, used = null) => ({ code, events: event, ticket_types: { name: type }, checked_in_at: used });
  const folders = ticketFolders([t('B2', octane, 'General'), t('A1', rambo, 'VIP'), t('C3', octane, 'General', 'x'), t('A0', rambo, 'General'), t('A9', octane, 'Early')]);
  assert.deepEqual(folders.map((folder) => folder.event.title), ['Rambo', 'Octane summit'], 'soonest event first');
  assert.deepEqual(folders[0].tickets.map((ticket) => ticket.code), ['A0', 'A1']);
  assert.deepEqual(folders[1].tickets.map((ticket) => ticket.code), ['A9', 'B2', 'C3']);
  assert.equal(folderCount(folders[1].tickets), '3 tickets · 1 used');
  assert.equal(folderCount(folders[0].tickets.slice(0, 1)), '1 ticket');
  assert.deepEqual(ticketFolders([]), []);
});

test('"See my tickets" opens that event\'s folder', async () => {
  const { parseRoute, hashFor, resolveRoute } = await import('../src/router.js');
  const id = 'c338800d-43b2-4c9d-aa6f-39affb44b5f3';
  assert.deepEqual(parseRoute(`#/tickets/${id}`), { screen: 'tickets', id });
  assert.equal(hashFor({ screen: 'tickets', id }), `#/tickets/${id}`);
  assert.equal(hashFor({ screen: 'tickets' }), '#/tickets');
  assert.deepEqual(parseRoute('#/tickets'), { screen: 'tickets' });
  assert.deepEqual(resolveRoute({ screen: 'tickets', id }, false), { screen: 'signin' });
});

test('tickets held by other people\'s unfinished checkouts cannot be chosen (D-009)', async () => {
  const { buyable, HELD_NOTE } = await import('../src/tickets/rules.js');
  // Rambo: 7 offered, 6 sold, the last one held by someone paying right now.
  const rambo = { id: 'r', price_cents: 10000, quantity: 7, sold: 6, held: 1 };
  assert.equal(remaining(rambo), 1);
  assert.equal(buyable(rambo), 0);
  assert.equal(maxFor(rambo, {}), 0, 'the + button stays off');
  assert.equal(availabilityLabel(rambo), '85% sold', 'it is not sold out (6 of 7 is 85%)');
  assert.match(HELD_NOTE, /come back within 30 minutes/);
  assert.equal(buyable({ ...rambo, held: 0 }), 1);
  assert.equal(buyable({ ...rambo, held: undefined }), 1);
  assert.match(checkoutErrorMessage('tickets_held'), /being paid for by other people/);
  assert.match(checkoutErrorMessage('sold_out'), /not enough/);
  const sql = readFileSync(new URL('../supabase/016_ticket_holds.sql', import.meta.url), 'utf8');
  assert.match(sql, /update public\.orders o set status = 'failed'\s+where o\.buyer_id = buyer and o\.event_id = p_event_id and o\.status = 'pending';/);
  assert.match(sql, /raise exception 'tickets_held'/);
  assert.match(sql, /o\.buyer_id is distinct from auth\.uid\(\)/);
  assert.ok(sql.indexOf("set status = 'failed'") < sql.indexOf('insert into public.orders'), 'own holds are let go before the new order is counted');
});

test('how much is sold shows only at 75, 85 and 90%, then nothing new until sold out', () => {
  assert.deepEqual(SALES_STEPS, [90, 85, 75]);
  const shown = (pct) => salesStep(pct);
  assert.equal(shown(0), null);
  assert.equal(shown(74), null);
  assert.equal(shown(75), 75);
  assert.equal(shown(84), 75);
  assert.equal(shown(85), 85);
  assert.equal(shown(89), 85);
  assert.equal(shown(90), 90);
  assert.equal(shown(94), 90);
  assert.equal(shown(95), 90);
  assert.equal(shown(99), 90, 'it stays at 90 while the last tickets sell');
  // 100 tickets, all of them on sale. Walk through every sale.
  const labels = new Set();
  for (let sold = 0; sold <= 100; sold += 1) labels.add(availabilityLabel({ quantity: 100, sold }));
  assert.deepEqual([...labels], ['Tickets available', 'Selling fast', '75% sold', '85% sold', '90% sold', 'Sold out']);
  assert.equal(availabilityLabel({ quantity: 100, sold: 99 }), '90% sold');
  assert.equal(availabilityLabel({ quantity: 100, sold: 100 }), 'Sold out');
  assert.equal(shareOfSellable({ quantity: 100, sold: 75 }), 75);
  assert.equal(availabilityLabel({ quantity: 100, sold: 74 }), 'Selling fast');
  assert.equal(availabilityLabel({ quantity: 100, sold: 75 }), '75% sold');
});

test('before 75%: a bar without a number, with "Tickets available" or "Selling fast" from 50%', () => {
  assert.equal(earlyWords(0), 'Tickets available');
  assert.equal(earlyWords(49), 'Tickets available');
  assert.equal(earlyWords(50), 'Selling fast');
  assert.equal(earlyWords(74), 'Selling fast');
  // Art show: 22 of 30 (73%).
  const artShow = { quantity: 30, sold: 22 };
  assert.equal(availabilityLabel(artShow), 'Selling fast');
  assert.equal(meterPercent(artShow), 73);
  assert.equal(availabilityLabel({ ...artShow, sold: 23 }), '75% sold');
  assert.equal(meterPercent({ ...artShow, sold: 26 }), 85, 'the bar shows the step, not 86.67');
  assert.equal(meterPercent({ ...artShow, sold: 29 }), 90, 'the bar stops at 90 while the last ticket is on sale');
  assert.equal(meterPercent({ quantity: 7, sold: 7 }), 100);
  // Octane summit today: 20 of 45 (44%).
  assert.equal(availabilityLabel({ quantity: 50, sold: 20 }), 'Tickets available');
  assert.equal(salesTone(eventSales([{ quantity: 50, sold: 20 }])), 'good');
  assert.equal(salesTone(eventSales([{ quantity: 30, sold: 20 }])), 'waiting');
  assert.equal(salesTone(eventSales([{ quantity: 7, sold: 6 }])), 'waiting', 'one ticket left is not sold out');
  assert.equal(salesTone(eventSales([{ quantity: 7, sold: 7 }])), 'bad');
});

test('the ticket box uses the same colours: green available, amber from 50% and at the steps, red sold out', () => {
  assert.equal(ticketTone({ quantity: 50, sold: 20 }), 'good');
  assert.equal(ticketTone({ quantity: 30, sold: 20 }), 'waiting', 'Selling fast');
  assert.equal(ticketTone({ quantity: 30, sold: 23 }), 'waiting', '75% sold');
  assert.equal(ticketTone({ quantity: 7, sold: 6 }), 'waiting', 'one left');
  assert.equal(ticketTone({ quantity: 7, sold: 7 }), 'bad');
});

test('alerts go out at exactly the steps the app shows (75, 85, 90, then sold out)', async () => {
  const job = await import('../supabase/functions/send-reminders/schedule.js');
  for (let sold = 0; sold <= 100; sold += 1) {
    const types = [{ quantity: 100, sold }];
    const shown = eventSalesLabel(eventSales(types));
    const step = job.salesMilestone(job.eventSales(types));
    if (step === 100) assert.equal(shown, 'Sold out');
    else if (step > 0) assert.equal(shown, `${step}% of tickets sold`, `sold ${sold}`);
    else assert.ok(!/%/.test(shown), `sold ${sold}: ${shown}`);
  }
  const sql = readFileSync(new URL('../supabase/019_sales_alert_steps.sql', import.meta.url), 'utf8');
  assert.match(sql, /check \(sales_notice_pct in \(0, 75, 85, 90, 95, 100\)\)/);
  assert.match(readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8'), /\.lt\('sales_notice_pct', 100\)/);
});

test('022: ticket sales stop at the end time, not the start', async () => {
  const { ticketsOnSale } = await import('../src/events/rules.js');
  const now = Date.parse('2027-01-16T12:00:00Z');
  const festival = { starts_at: '2027-01-15T08:00:00Z', ends_at: '2027-01-17T20:00:00Z' };
  assert.equal(ticketsOnSale(festival, now), true, 'started yesterday, ends tomorrow: still selling');
  assert.equal(ticketsOnSale({ ...festival, ends_at: '2027-01-16T11:59:00Z' }, now), false, 'ended a minute ago');
  assert.equal(ticketsOnSale({ starts_at: '2027-01-16T13:00:00Z' }, now), true, 'no end time: until the start');
  assert.equal(ticketsOnSale({ starts_at: '2027-01-16T11:00:00Z' }, now), false);
  const sql = readFileSync(new URL('../supabase/022_sales_until_end.sql', import.meta.url), 'utf8');
  assert.match(sql, /e\.status = 'live' and e\.ends_at > now\(\)/);
  assert.doesNotMatch(sql, /e\.starts_at > now\(\)/);
  const dry = readFileSync(new URL('../supabase/tests/022_dryrun.sql', import.meta.url), 'utf8');
  assert.ok(dry.includes(sql.slice(sql.indexOf('begin;') + 6, sql.lastIndexOf('commit;'))), 'the dry run runs exactly the script');
  assert.match(readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8'), /\.gt\('ends_at', new Date\(now\)\.toISOString\(\)\)/);
});
