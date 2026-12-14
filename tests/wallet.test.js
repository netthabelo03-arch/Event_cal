import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { googleTicket, googleSaveClaims, googleSaveUrl, googleId, applePass, myTicketsUrl, readPassLink, passLinkBody, PASS_LINK_MINUTES, CODE_SECONDS } from '../supabase/functions/wallet/passes.js';
import { walletFor, WALLET_LABEL } from '../src/tickets/wallet.js';
import { CODE_SECONDS as APP_SECONDS } from '../src/tickets/live.js';
import { GOOGLE_WALLET_ON, APPLE_WALLET_ON } from '../src/config.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const EVENT = { id: '11111111-1111-4111-8111-111111111111', title: 'Deaby day', starts_at: '2026-12-18T19:00:00Z', ends_at: '2026-12-18T21:00:00Z', venue: 'FNB stadium', city: 'Johannesburg' };
const TICKET = { ticketId: '22222222-2222-4222-8222-222222222222', code: '3F9A1C7B2D4E', secret: 'ab'.repeat(32), secretTag: 'deadbeef', ticketType: 'General', holder: 'Lerato M', event: EVENT, appUrl: 'https://example.org/Event_cal/', logoUrl: 'https://example.org/Event_cal/icons/icon-192.png', issuerId: '3388000000012345678' };

test('Google Wallet: the same changing code as My tickets', () => {
  const { eventClass, ticket } = googleTicket(TICKET);
  assert.equal(eventClass.id, '3388000000012345678.event-11111111-1111-4111-8111-111111111111');
  assert.equal(ticket.classId, eventClass.id);
  assert.equal(ticket.id, '3388000000012345678.ticket-22222222-2222-4222-8222-222222222222-deadbeef', 'a new holder (new secret) gets a new pass');
  assert.equal(ticket.rotatingBarcode.valuePattern, '3F9A1C7B2D4E{totp_value_0}', 'the door reads it like the app\'s QR code');
  assert.deepEqual(ticket.rotatingBarcode.totpDetails, { periodMillis: '45000', algorithm: 'TOTP_SHA1', parameters: [{ key: 'ab'.repeat(32), valueLength: 6 }] });
  assert.equal(CODE_SECONDS, APP_SECONDS);
  assert.equal(eventClass.eventName.defaultValue.value, 'Deaby day');
  assert.equal(ticket.linksModuleData.uris[0].uri, 'https://example.org/Event_cal/#/tickets/11111111-1111-4111-8111-111111111111');
  const claims = googleSaveClaims({ serviceEmail: 'wallet@x.iam.gserviceaccount.com', origins: ['https://example.org'], eventClass, ticket, now: 1_700_000_000_000 });
  assert.equal(claims.aud, 'google');
  assert.equal(claims.typ, 'savetowallet');
  assert.deepEqual(claims.payload.eventTicketObjects, [ticket]);
  assert.equal(googleSaveUrl('abc'), 'https://pay.google.com/gp/v/save/abc');
  assert.equal(googleId('1', 'ticket', 'a/b c'), '1.ticket-abc');
});

test('Apple Wallet: the event and a link to My tickets, and no code to scan', () => {
  const pass = applePass({ ...TICKET, passTypeId: 'pass.com.myd.plusespot', teamId: 'ABCDE12345' });
  assert.equal(pass.formatVersion, 1);
  assert.equal(pass.serialNumber, TICKET.ticketId);
  assert.equal(pass.relevantDate, EVENT.starts_at, 'comes up on the lock screen near the event');
  assert.equal(pass.barcodes, undefined);
  assert.equal(pass.barcode, undefined);
  assert.equal(pass.sharingProhibited, true);
  assert.equal(pass.eventTicket.primaryFields[0].value, 'Deaby day');
  assert.match(pass.eventTicket.backFields[0].value, /changes every 45 seconds/);
  assert.equal(pass.eventTicket.backFields[1].value, myTicketsUrl(TICKET.appUrl, EVENT.id));
});

test('Apple pass links are short-lived', () => {
  const now = Date.parse('2026-12-13T10:00:00Z');
  assert.equal(PASS_LINK_MINUTES, 10);
  const body = passLinkBody(TICKET.ticketId, now + 60_000);
  assert.equal(readPassLink(body, now), TICKET.ticketId);
  assert.equal(readPassLink(body, now + 120_000), null, 'expired');
  assert.equal(readPassLink('nonsense', now), null);
  const fn = read('../supabase/functions/wallet/index.ts');
  assert.match(fn, /if \(!ticketId \|\| mac !== await hmacHex\(body\)\) return fail\('link_expired', 403\);/);
  assert.match(fn, /if \(!ticket \|\| ticket\.owner_id !== userId\) return fail\('not_your_ticket', 403\);/);
  assert.match(fn, /signed\.sign\(\{ detached: true \}\);/);
});

test('the wallet button: Apple on iPhones, Google elsewhere, and off until set up', () => {
  const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 };
  const android = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l', maxTouchPoints: 5 };
  assert.equal(walletFor(iphone, { google: true, apple: true }), 'apple');
  assert.equal(walletFor(android, { google: true, apple: true }), 'google');
  assert.equal(walletFor(iphone, { google: true, apple: false }), null);
  assert.equal(WALLET_LABEL.google, 'Add to Google Wallet');
  assert.equal(GOOGLE_WALLET_ON, true, 'Google Wallet keys are in Supabase (15 Dec)');
  assert.equal(APPLE_WALLET_ON, false);
  assert.match(read('../supabase/056_totp_codes.sql'), /\('F5', 'Planned features', 'Set up Google Wallet and Apple Wallet for tickets/);
});
