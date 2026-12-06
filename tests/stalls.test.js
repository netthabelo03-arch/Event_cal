import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSeller, cleanSellerPhone, checkStallSetup, stallsLeft, stallWords, admitsWords, applicationState, applicationCents, hostTotals, payByWords, stallErrorMessage, STATE_LABEL, PAY_HOURS } from '../src/stalls/rules.js';
import { parseRoute, hashFor, PROTECTED_SCREENS } from '../src/router.js';
import { menuLinks } from '../src/usermenu.js';
import { ticketsOnly } from '../src/events/api.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const sql = read('../supabase/050_stalls.sql');

test('stalls: a seller needs a name, what they sell and a phone number', () => {
  assert.equal(checkSeller({ name: 'Mama T’s Kitchen', goods: 'Braai plates', phone: '082 555 0143' }), null);
  assert.equal(cleanSellerPhone('(082) 555-0143'), '0825550143');
  const errors = checkSeller({ name: 'M', goods: '', phone: '12' });
  assert.ok(errors.name && errors.goods && errors.phone);
  assert.equal(checkSeller({ name: 'Ice Boys', goods: 'Slush', phone: '+27825550143' }), null);
});

test('stalls: the Host sets the price (0 is free), how many, and how many people one lets in', () => {
  const good = checkStallSetup({ price: 'R 350', quantity: '20', admits: '2', wanted: ' Food ' });
  assert.deepEqual(good.values, { priceCents: 35000, quantity: 20, admits: 2, wanted: 'Food' });
  assert.equal(checkStallSetup({ price: '0', quantity: '1', admits: '1', wanted: '' }).values.priceCents, 0);
  assert.equal(checkStallSetup({ price: '49,50', quantity: '5', admits: '3', wanted: '' }).values.priceCents, 4950);
  const bad = checkStallSetup({ price: '', quantity: '0', admits: '21', wanted: 'x'.repeat(201) });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.price && bad.errors.quantity && bad.errors.admits && bad.errors.wanted);
  assert.equal(checkStallSetup({ price: '-5', quantity: '2.5', admits: '2', wanted: '' }).ok, false);
});

test('stalls: counting and wording', () => {
  assert.equal(stallsLeft({ quantity: 20, taken: 8 }), 12);
  assert.equal(stallsLeft({ quantity: 3, taken: 5 }), 0);
  assert.equal(stallsLeft(null), 0);
  assert.equal(stallWords(1), '1 stall');
  assert.equal(stallWords(3), '3 stalls');
  assert.equal(admitsWords(1), 'lets in 1 person');
  assert.equal(admitsWords(2), 'lets in 2 people');
  assert.equal(payByWords('2026-12-08T12:00:00Z'), 'Tue 8 Dec, 14:00');
  assert.equal(PAY_HOURS, 48);
  assert.match(sql, /stall_pay_hours\(\)\s+returns integer language sql immutable set search_path = '' as \$\$ select 48; \$\$;/, 'the database gives the same 48 hours');
});

test('stalls: where an application stands', () => {
  const now = Date.parse('2026-12-06T10:00:00Z');
  assert.equal(applicationState({ status: 'waiting' }, now), 'waiting');
  assert.equal(applicationState({ status: 'approved', pay_by: '2026-12-08T10:00:00Z' }, now), 'approved');
  assert.equal(applicationState({ status: 'approved', pay_by: '2026-12-06T09:59:00Z' }, now), 'expired', 'the time to pay ran out');
  assert.equal(applicationState({ status: 'paid', orders: { refund_status: null } }, now), 'paid');
  assert.equal(applicationState({ status: 'paid', orders: { refund_status: 'processed' } }, now), 'refunded');
  assert.equal(applicationState({ status: 'declined' }, now), 'declined');
  for (const state of ['waiting', 'approved', 'expired', 'paid', 'refunded', 'declined', 'withdrawn']) assert.ok(STATE_LABEL[state], `a word for ${state}`);
  assert.equal(applicationCents({ quantity: 2, unit_price_cents: 35000 }), 70000);
});

test('stalls: the Host\'s three numbers', () => {
  const now = Date.parse('2026-12-06T10:00:00Z');
  const totals = hostTotals([
    { status: 'waiting', quantity: 1, unit_price_cents: 35000 },
    { status: 'waiting', quantity: 4, unit_price_cents: 35000 },
    { status: 'approved', pay_by: '2026-12-08T10:00:00Z', quantity: 2, unit_price_cents: 35000 },
    { status: 'approved', pay_by: '2026-12-01T10:00:00Z', quantity: 9, unit_price_cents: 35000 },
    { status: 'paid', quantity: 3, unit_price_cents: 20000, orders: { refund_status: null } },
    { status: 'paid', quantity: 1, unit_price_cents: 20000, orders: { refund_status: 'processed' } },
    { status: 'declined', quantity: 5, unit_price_cents: 35000 },
  ], now);
  assert.deepEqual(totals, { taken: 5, toAnswer: 2, paidCents: 60000 });
});

test('stalls: every refusal from the database has a plain sentence', () => {
  const codes = [...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((match) => match[1]);
  const known = new Set(['unknown_ticket_type', 'no_tickets_chosen', 'sold_out', 'tickets_held', 'too_many_tickets']);
  for (const code of new Set(codes)) {
    if (known.has(code)) continue; // ticket refusals: src/tickets/rules.js
    assert.notEqual(stallErrorMessage(code), stallErrorMessage('something_else'), `a sentence for ${code}`);
  }
});

test('stalls: the screens have addresses, need an account, and sellers get a menu link', () => {
  assert.deepEqual(parseRoute('#/stalls'), { screen: 'stalls' });
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(parseRoute(`#/sellers/${id}`), { screen: 'sellers', id });
  assert.equal(hashFor({ screen: 'sellers', id }), `#/sellers/${id}`);
  assert.notEqual(parseRoute('#/sellers/not-an-id').screen, 'sellers');
  assert.ok(PROTECTED_SCREENS.includes('stalls') && PROTECTED_SCREENS.includes('sellers'));
  const links = (profile) => menuLinks(profile, false).map((link) => link.href);
  assert.ok(links({ role: 'goer', also_seller: true }).includes('#/stalls'));
  assert.ok(!links({ role: 'goer', also_seller: false }).includes('#/stalls'));
  assert.ok(!links({ role: 'host' }).includes('#/stalls'));
});

test('stalls: prices and "sold" on event lists are about tickets, never the stall', () => {
  const event = { id: 'e', ticket_types: [{ kind: 'ticket', price_cents: 15000 }, { kind: 'stall', price_cents: 35000 }] };
  assert.deepEqual(ticketsOnly(event).ticket_types, [{ kind: 'ticket', price_cents: 15000 }]);
  assert.equal(ticketsOnly(null), null);
  assert.deepEqual(ticketsOnly({ id: 'e' }), { id: 'e' });
  assert.match(read('../src/tickets/api.js'), /\.eq\('event_id', eventId\)\.eq\('kind', 'ticket'\)/, 'the ticket box never lists the stall');
  const events = read('../src/events/api.js');
  assert.equal((events.match(/data\.map\(ticketsOnly\)/g) ?? []).length, 3);
});

test('stalls (050): Goers and visitors cannot read stalls or applications', () => {
  assert.match(sql, /create policy "Anyone can see tickets of live events"\s+on public\.ticket_types for select to anon, authenticated\s+using \(kind = 'ticket' and exists/);
  assert.match(sql, /revoke all on public\.stall_applications from anon, authenticated;\s+grant select on public\.stall_applications to authenticated;/);
  assert.match(sql, /create policy "Sellers see their own applications"[\s\S]{0,120}\(select auth\.uid\(\)\) = seller_id/);
  assert.match(sql, /create policy "Hosts see applications to their events"[\s\S]{0,200}e\.host_id = \(select auth\.uid\(\)\)/);
  assert.doesNotMatch(sql, /grant [a-z, ]*(insert|update|delete)[a-z, ]* on public\.stall_applications/, 'applications change only through the functions');
  assert.match(sql, /if not host and not public\.is_seller\(\) then return; end if;/, 'the offer goes to sellers and the Host only');
  for (const name of ['save_seller', 'save_event_stalls', 'stall_offer', 'events_wanting_sellers', 'apply_for_stall', 'withdraw_stall', 'answer_stall']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon;`), `${name} is not for visitors`);
  }
  for (const body of sql.split('create or replace function').slice(1)) {
    if (/security definer/.test(body.split('$$')[0])) assert.match(body.split('$$')[0], /set search_path = ''/, 'every privileged function has a fixed search path');
  }
});

test('stalls (050): approve first, then pay the Host\'s price with no booking fee', () => {
  assert.match(sql, /if e\.host_id = caller then raise exception 'own_event'/, 'a Host cannot take a stall at their own event');
  assert.match(sql, /if a\.status <> 'waiting' then raise exception 'already_answered'/);
  assert.match(sql, /pay_by = least\(now\(\) \+ make_interval\(hours => public\.stall_pay_hours\(\)\), e\.ends_at\)/);
  assert.match(sql, /a\.seller_id = buyer and a\.status = 'approved' and a\.pay_by > now\(\) and a\.quantity = wanted/, 'only the buyer\'s own approved application, in time, for the number approved');
  assert.match(sql, /values \(new_order, tt\.id, wanted, app\.unit_price_cents\)/, 'at the price that stood when they applied');
  assert.match(sql, /booking_fee_cents = public\.booking_fee_cents\(ticket_total\)/, 'the booking fee is worked out on tickets only');
  assert.match(sql, /fee_cents = round\(total \* 0\.05\)/, 'plusespot keeps its 5% of the Host\'s share');
  assert.match(sql, /a\.status = 'approved' and a\.pay_by > now\(\)\), 0\);/, 'an approval that ran out of time holds no stall');
  assert.match(sql, /create trigger orders_stall_paid after update of status on public\.orders/);
  assert.doesNotMatch(sql, /one stall per seller|stalls_per_seller/, 'no limit on stalls per seller');
});

test('stalls: the screens are wired in', () => {
  assert.match(read('../src/app.js'), /stalls: \(\) => import\('\.\/screens\/stalls\.js'\)[\s\S]{0,80}sellers: \(\) => import\('\.\/screens\/sellers\.js'\)/);
  assert.match(read('../src/screens/profile.js'), /sellerSection\(session,/);
  const form = read('../src/screens/newevent.js');
  assert.match(form, /const stalls = stallFields\(null, 'stall'\);/);
  assert.match(form, /if \(!ok \|\| !ticketCheck\.ok \|\| !stallCheck\.ok \|\| teamCheck\.error\)/);
  assert.match(form, /await saveEventStalls\(saved\.id, \{ on: true, \.\.\.stallCheck\.values \}\);/);
  const page = read('../src/screens/detail.js');
  assert.match(page, /const stall = await stallBox\(event, viewerId, profile\);/);
  assert.match(read('../src/stalls/box.js'), /if \(!viewerId \|\| profile\?\.also_seller !== true \|\| event\.host_id === viewerId\) return null;/, 'only a seller, and never the Host, gets the stall box');
  assert.match(read('../src/screens/myevents.js'), /href: `#\/sellers\/\$\{event\.id\}`/);
  assert.match(read('../src/auth/api.js'), /'id, full_name, role, also_artist, also_seller'/);
  const terms = read('../src/screens/legal.js');
  assert.match(terms, /\['Stalls for sellers', \[/);
  assert.match(terms, /the Host of that event sees your business name, what you sell and your contact number/);
});

test('laptop: Promote an event, My stalls and Sellers use the full width, in columns', async () => {
  const { WIDE_SCREENS } = await import('../src/router.js');
  for (const screen of ['new-event', 'edit-event', 'stalls', 'sellers']) assert.ok(WIDE_SCREENS.includes(screen), `${screen} is a wide screen`);
  const css = read('../src/app.css');
  const laptop = css.slice(css.lastIndexOf('/* Promote an event, My stalls and Sellers on a laptop'));
  assert.match(laptop, /@media \(min-width: 1024px\) \{[\s\S]*\.ne-form \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  assert.match(laptop, /\.stalls-page \{ display: grid; grid-template-columns:/);
  assert.match(laptop, /\.sellers-page \{ display: grid; grid-template-columns:/);
  assert.match(laptop, /\.ne-part__title \{ display: none; \}/, 'phones keep the form as it was, without the extra headings');
  const form = read('../src/screens/newevent.js');
  for (const part of ['ne-part--media', 'ne-part--about', 'ne-part--sell']) assert.match(form, new RegExp(part));
});
