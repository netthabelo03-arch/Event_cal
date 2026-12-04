// Alerts (047, 5 Dec 2026): new events and tickets selling, only after the person says yes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settingsFrom, sourceLabel, NEVER_ASKED, ALERT_KINDS } from '../src/alerts/api.js';
import { newEventNotice, newEventEmail, salesAudience, alertReason } from '../supabase/functions/send-reminders/schedule.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('never asked means nothing new is sent; a saved row is read as the three switches', () => {
  assert.deepEqual(settingsFrom(null), { asked: false, newEvents: false, ticketSales: false, reminders: true });
  assert.deepEqual(NEVER_ASKED, settingsFrom(null));
  assert.deepEqual(settingsFrom({ new_events: true, ticket_sales: false, reminders: false }), { asked: true, newEvents: true, ticketSales: false, reminders: false });
  assert.deepEqual(ALERT_KINDS.map((kind) => kind.id), ['newEvents', 'ticketSales', 'reminders']);
  assert.equal(sourceLabel({ kind: 'artist', name: 'Tich' }), 'Tich · artist');
  assert.equal(sourceLabel({ kind: 'went', name: 'Soweto Sounds' }), 'Soweto Sounds · you went');
});

test('the new-event alert says what, when, where and why this person is told', () => {
  const event = { id: 'e1', title: 'Chippa vs Gallants', starts_at: '2026-12-16T13:00:00Z', venue: 'Venda stadium' };
  const notice = newEventNotice(event, 'team', 'https://example.com/app/');
  assert.equal(notice.title, 'New: Chippa vs Gallants');
  assert.equal(notice.body, 'Wed 16 Dec · Venda stadium. A team you follow is playing.');
  assert.equal(notice.url, 'https://example.com/app/#/event/e1');
  assert.equal(alertReason('went'), "You went to this Host's last event.");
  const email = newEventEmail(event, 'artist', 'https://example.com/app/');
  assert.equal(email.subject, 'New: Chippa vs Gallants');
  assert.match(email.text, /Switch it off in My reminders\./);
});

test('sales alerts go only to people whose "Tickets selling" switch is on', () => {
  const people = salesAudience(['a', 'b'], ['b', 'c'], ['d', 'a'], new Set(['b', 'd']));
  assert.deepEqual(people, [{ userId: 'b', holdsTicket: true }, { userId: 'd', holdsTicket: false }]);
  assert.deepEqual(salesAudience(['a'], [], [], new Set()), [], 'nobody said yes: nobody is told');
});

test('047: off until yes, one alert a day, never the Host, events already live are not announced', () => {
  const sql = read('../supabase/047_alerts.sql');
  assert.match(sql, /new_events boolean not null default false,\s+ticket_sales boolean not null default false,\s+reminders boolean not null default true,/);
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /grant (insert|update)[^;]*alert_settings/, 'the switches change only through save_alert_settings');
  assert.match(sql, /where e\.id = p_event_id and a\.user_id <> e\.host_id/);
  assert.match(sql, /grant execute on function public\.alert_audience\(uuid\) to service_role;/);
  assert.match(sql, /revoke all on function public\.alert_audience\(uuid\) from public, anon, authenticated;/);
  assert.match(sql, /update public\.events set announced_at = now\(\) where status = 'live' and announced_at is null;/);
  assert.match(sql, /primary key \(user_id, day\)/);
});

test('the job asks the switches and the daily limit before sending; the app asks on a first follow', () => {
  const job = read('../supabase/functions/send-reminders/index.ts');
  assert.match(job, /const allowed = await switchedOn\(\[\.\.\.new Set\(everyone\)\], 'ticket_sales'\);/);
  assert.match(job, /if \(!allowed\.has\(person\.user_id\) \|\| !\(await freeToday\(person\.user_id\)\)\) continue;/);
  assert.match(job, /if \(remindersOff\.has\(row\.user_id\)\) continue;/);
  assert.match(job, /\.is\('announced_at', null\)/);
  const ask = read('../src/alerts/ask.js');
  assert.match(ask, /if \(settings\.asked\) return;/);
  assert.match(ask, /saveAlertSettings\(userId, \{ newEvents: on, ticketSales: on, reminders: settings\.reminders \}\)/);
  assert.match(read('../src/music/socialui.js'), /if \(on\) askAboutAlerts\(viewerId, name\)/);
  assert.match(read('../src/reminders/teamui.js'), /askAboutAlerts\(viewerId, name\)/);
});
