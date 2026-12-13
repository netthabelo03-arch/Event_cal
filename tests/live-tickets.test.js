import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CODE_SECONDS, windowAt, secondsLeft, liveDigits, liveText, digitsLabel, clockOffset } from '../src/tickets/live.js';
import { scanParts, codeFromScan, scanMessage } from '../src/tickets/scan.js';
import { canSend, shareLink, SHARE_TOKEN, SHARE_HOURS_AFTER_END, shareErrorMessage, shareStateMessage } from '../src/tickets/share.js';
import { parseRoute, hashFor, resolveRoute, safeNext } from '../src/router.js';
import { moneyErrorMessage } from '../src/tickets/rules.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const sql = read('../supabase/054_live_tickets.sql');
const TOKEN = 'ab12'.repeat(16);

test('live codes: a new code every 45 seconds, the same in the app and the database', async () => {
  assert.equal(CODE_SECONDS, 45);
  assert.match(sql, /function public\.ticket_code_seconds\(\) returns integer[\s\S]{0,80}select 45;/);
  assert.equal(windowAt(0), 0);
  assert.equal(windowAt(44_999), 0);
  assert.equal(windowAt(45_000), 1);
  assert.equal(secondsLeft(0), 45);
  assert.equal(secondsLeft(44_000), 1);
  assert.equal(secondsLeft(45_000), 45);
  // Standard TOTP (RFC 6238), so Google Wallet shows the same digits: its published test values, 30-second steps, last 6 digits.
  const hex = Buffer.from('12345678901234567890').toString('hex');
  for (const [t, want] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']]) {
    assert.equal(await liveDigits(hex, Math.floor(t / 30)), want, String(t));
  }
  const totp = read('../supabase/056_totp_codes.sql');
  assert.match(totp, /extensions\.hmac\(int8send\(p_window\), decode\(p_secret, 'hex'\), 'sha1'\)/);
  assert.match(totp, /get_byte\(m, 19\) & 15 as at/);
  assert.match(totp, /% 1000000\)::text, 6, '0'\)/);
  const now = await liveDigits('0f3c9d7e2b1a4c5d8e9f0a1b2c3d4e5f', 100);
  assert.match(now, /^[0-9]{6}$/);
  assert.notEqual(now, await liveDigits('0f3c9d7e2b1a4c5d8e9f0a1b2c3d4e5f', 101), 'the next 45 seconds have another code');
  assert.notEqual(now, await liveDigits('aa3c9d7e2b1a4c5d8e9f0a1b2c3d4e5f', 100), 'another ticket has another code');
  assert.equal(liveText('3F9A1C7B2D4E', '048213'), '3F9A1C7B2D4E048213');
  assert.equal(digitsLabel('048213'), '048 213');
});

test('live codes: a phone whose clock is wrong is corrected by the server\'s time', () => {
  assert.equal(clockOffset('2026-12-07T10:00:30Z', Date.parse('2026-12-07T10:00:00Z')), 30_000);
  assert.equal(clockOffset(undefined, 5), 0);
  assert.match(sql, /function public\.my_ticket_keys\(\)[\s\S]{0,400}where t\.owner_id = auth\.uid\(\)/, 'only the holder gets a ticket\'s secret');
  assert.match(sql, /alter table public\.ticket_keys enable row level security;\nrevoke all on table public\.ticket_keys from anon, authenticated;/, 'nobody reads the secrets directly');
});

test('at the door: the code and its 6 digits are told apart', () => {
  assert.deepEqual(scanParts('3F9A1C7B2D4E048213'), { code: '3F9A1C7B2D4E', digits: '048213', text: '3F9A1C7B2D4E048213' });
  assert.deepEqual(scanParts('3f9a 1c7b 2d4e 048 213'), { code: '3F9A1C7B2D4E', digits: '048213', text: '3F9A1C7B2D4E048213' });
  assert.deepEqual(scanParts('3F9A1C7B2D4E'), { code: '3F9A1C7B2D4E', digits: null, text: '3F9A1C7B2D4E' });
  assert.equal(scanParts('hello'), null);
  assert.equal(scanParts('3F9A1C7B2D4E04821'), null, 'five digits is not a live code');
  assert.equal(codeFromScan('3F9A1C7B2D4E048213'), '3F9A1C7B2D4E');
  assert.equal(scanMessage({ result: 'expired' }).title, 'Old code');
  assert.equal(scanMessage({ result: 'old_picture' }).title, 'A picture of a ticket');
  assert.equal(scanMessage({ result: 'needs_live' }).tone, 'bad');
});

test('at the door: the digits must be right; without them only the Host may check in by hand', () => {
  // This window, the one before and the one after.
  assert.match(sql, /generate_series\(-1, 1\) as step/);
  const host = sql.slice(sql.indexOf('function public.check_in_ticket'), sql.indexOf('function public.door_check_in'));
  const door = sql.slice(sql.indexOf('function public.door_check_in'), sql.indexOf('create table if not exists public.ticket_shares'));
  assert.match(host, /if scanned\.digits is not null and not public\.ticket_code_ok\(t\.id, scanned\.digits\) then\s+return query select 'expired'/);
  assert.doesNotMatch(host, /needs_live/, 'the Host may type a code without digits');
  assert.match(door, /if scanned\.digits is null then\s+return query select 'needs_live'/);
  assert.match(door, /if not public\.ticket_code_ok\(t\.id, scanned\.digits\) then\s+return query select 'expired'/);
  // A used ticket says so before anything else, on both.
  for (const body of [host, door]) assert.ok(body.indexOf("'already_used'") < body.indexOf("'expired'"));
  // The screens: a scanned code without digits is a picture and is not sent; a typed one goes to the Host's by-hand check.
  const scan = read('../src/screens/scan.js');
  assert.match(scan, /if \(!typed && parts\.digits === null\) \{\s+last = \{ code, at: now \};\s+showResult\(\{ result: 'old_picture' \}\);/);
  assert.match(scan, /await handle\(input\.value, true\);/);
  assert.match(read('../src/screens/door.js'), /show\(\{ result: typed \? 'needs_live' : 'old_picture' \}\);/);
});

test('sending: only the buyer, only unused tickets, never a stall, until 5 hours after the end', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const ticket = { orders: { status: 'paid', refund_status: null }, checked_in_at: null, ticket_types: { name: 'General', kind: 'ticket' }, events: { starts_at: '2026-12-20T18:00:00Z', ends_at: '2026-12-20T23:00:00Z' } };
  assert.equal(canSend(ticket, now), true);
  assert.equal(canSend({ ...ticket, orders: null }, now), false, 'a ticket that was sent to you cannot be sent on');
  assert.equal(canSend({ ...ticket, checked_in_at: '2026-12-20T18:05:00Z' }, now), false);
  assert.equal(canSend({ ...ticket, ticket_types: { name: 'Stall', kind: 'stall' } }, now), false);
  assert.equal(canSend({ ...ticket, orders: { status: 'paid', refund_status: 'pending' } }, now), false);
  assert.equal(SHARE_HOURS_AFTER_END, 5);
  assert.equal(canSend(ticket, Date.parse('2026-12-21T03:59:00Z')), true);
  assert.equal(canSend(ticket, Date.parse('2026-12-21T04:01:00Z')), false);
  assert.match(sql, /function public\.share_hours_after_end\(\) returns integer[\s\S]{0,80}select 5;/);
  assert.match(sql, /o\.buyer_id = caller and o\.status = 'paid' and o\.refund_status is null\) then\s+raise exception 'buyer_only'/);
  assert.match(sql, /tt\.kind <> 'ticket'\) then\s+raise exception 'stalls_stay'/);
  assert.match(sql, /if t\.checked_in_at is not null then raise exception 'ticket_used'/);
});

test('taking: the ticket moves, its secret changes, and the link works once', () => {
  const claim = sql.slice(sql.indexOf('function public.claim_ticket_share'), sql.indexOf('function public.my_ticket_shares'));
  assert.match(claim, /update public\.tickets k set owner_id = caller where k\.id = t\.id;/);
  assert.match(claim, /update public\.ticket_keys k set secret = public\.new_ticket_secret\(\) where k\.ticket_id = t\.id;/, 'the sender\'s copy stops working');
  assert.match(claim, /raise exception 'share_taken'/);
  assert.match(claim, /if s\.expires_at <= now\(\) then raise exception 'share_expired'/);
  assert.match(claim, /if s\.from_user = caller then raise exception 'share_own'/);
  assert.match(claim, /t\.owner_id <> s\.from_user then raise exception 'share_cancelled'/);
  assert.match(sql, /revoke all on function public\.claim_ticket_share\(text\) from public, anon;/, 'taking needs an account');
  assert.match(sql, /grant execute on function public\.ticket_share_info\(text\) to anon, authenticated;/, 'what the link is for shows before logging in');
  // The buyer cannot cancel the order for a refund once someone took one of its tickets.
  assert.match(sql, /t\.owner_id <> o\.buyer_id\) then\s+raise exception 'ticket_sent'/);
  assert.match(moneyErrorMessage('ticket_sent'), /cannot be cancelled/);
  for (const status of ['taken', 'cancelled', 'expired', 'used', 'own', 'unknown', 'yours']) assert.equal(typeof shareStateMessage(status), 'string');
  assert.equal(shareStateMessage('open'), null);
  assert.match(shareErrorMessage({ message: 'buyer_only' }), /cannot be sent on/);
});

test('the link has its own address; logging in comes back to it', () => {
  assert.ok(SHARE_TOKEN.test(TOKEN));
  assert.equal(shareLink(TOKEN, 'https://example.org/app/'), `https://example.org/app/#/ticket/${TOKEN}`);
  assert.deepEqual(parseRoute(`#/ticket/${TOKEN}`), { screen: 'take', id: TOKEN });
  assert.equal(hashFor({ screen: 'take', id: TOKEN }), `#/ticket/${TOKEN}`);
  assert.deepEqual(resolveRoute({ screen: 'take', id: TOKEN }, false), { screen: 'take', id: TOKEN }, 'anyone may see what the link is for');
  assert.equal(safeNext(`#/ticket/${TOKEN}`), `#/ticket/${TOKEN}`);
  assert.deepEqual(parseRoute('#/ticket/short'), { screen: 'discover' });
  const take = read('../src/screens/take.js');
  assert.match(take, /askToSignIn\('ticket', `#\/ticket\/\$\{id\}`\)/);
  assert.match(take, /window\.location\.hash = `#\/tickets\/\$\{eventId\}`;/);
});
