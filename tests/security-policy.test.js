import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { contentPolicy, inlineScriptHashes, DATA_HOST } from '../tools/stamp.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const ROOT = new URL('..', import.meta.url).pathname;
const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)?.[1] ?? '';
const rule = (name) => policy.split('; ').find((part) => part.startsWith(`${name} `))?.slice(name.length + 1).split(' ') ?? [];

test('policy: the page carries a content security policy, before any script', () => {
  assert.ok(policy.length > 0, 'index.html has the policy');
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'it is read before the first script runs');
  assert.equal(policy, contentPolicy(inlineScriptHashes(html)), 'and it is the one tools/stamp.mjs writes');
});

test('policy: code runs only from plusespot, the library host, and the page\'s own stamped scripts', () => {
  const scripts = rule('script-src');
  assert.ok(scripts.includes("'self'") && scripts.includes('https://cdn.jsdelivr.net'));
  assert.ok(!scripts.includes("'unsafe-inline'"), 'no script written into the page by someone else can run');
  assert.ok(!scripts.includes("'unsafe-eval'"), 'no text can be turned into code');
  assert.ok(!scripts.some((source) => source === '*' || source === 'https:' || source === 'data:'), 'no open door');
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.ok(inline.length >= 6, 'the theme, frame guard, install, start-up, import map and app scripts');
  for (const text of inline) {
    const hash = `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
    assert.ok(scripts.includes(hash), 'every script in the page is named by its fingerprint');
  }
  assert.equal(scripts.filter((source) => source.startsWith("'sha256-")).length, inline.length, 'and no fingerprint is left over');
});

test('policy: data goes only to plusespot\'s own database; nothing else is allowed in', () => {
  assert.deepEqual(rule('default-src'), ["'self'"]);
  assert.deepEqual(rule('connect-src'), ["'self'", `https://${DATA_HOST}`, `wss://${DATA_HOST}`, 'https://cdn.jsdelivr.net']);
  assert.deepEqual(rule('img-src'), ["'self'", 'data:', 'blob:', `https://${DATA_HOST}`]);
  assert.deepEqual(rule('media-src'), ["'self'", 'blob:', `https://${DATA_HOST}`]);
  assert.deepEqual(rule('font-src'), ["'self'", 'https://fonts.gstatic.com']);
  assert.deepEqual(rule('object-src'), ["'none'"]);
  assert.deepEqual(rule('frame-src'), ["'none'"]);
  assert.deepEqual(rule('base-uri'), ["'self'"]);
  assert.deepEqual(rule('form-action'), ["'self'"]);
  assert.match(read('../src/config.js'), new RegExp(DATA_HOST.replace(/\./g, '\\.')), 'the policy names the database the app uses');
});

test('policy: the app asks for nothing the policy would refuse', () => {
  const files = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : path.endsWith('.js') ? [path] : []; });
  const allowed = [`https://${DATA_HOST}`, 'https://cdn.jsdelivr.net', 'https://checkout.paystack.com', 'https://www.google.com/maps', 'https://wa.me', 'https://fonts.'];
  for (const path of files(join(ROOT, 'src'))) {
    const text = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const address of text.match(/https:\/\/[A-Za-z0-9.-]+[^\s'"`)]*/g) ?? []) {
      assert.ok(allowed.some((start) => address.startsWith(start)), `${path.slice(ROOT.length)} uses ${address}: add it to the policy, or it is a link people tap`);
    }
  }
  // The last three are pages people are sent to (payment, a map, WhatsApp), which a policy in the page does not govern.
});

test('fair counts (051): a play or view counts once per signed-in person per day, never for your own', () => {
  const sql = read('../supabase/051_fair_counts.sql');
  for (const name of ['record_play', 'record_view']) {
    const body = sql.slice(sql.indexOf(`function public.${name}`), sql.indexOf(`grant execute on function public.${name}`));
    assert.match(body, /if caller is null then return; end if;/, `${name}: visitors without an account are not counted`);
    assert.match(body, /if not found or owner = caller then return; end if;/, `${name}: not your own`);
    assert.match(body, /insert into public\.counted_today[\s\S]*on conflict do nothing;\s+get diagnostics fresh = row_count;\s+if fresh = 0 then return; end if;/, `${name}: once a day`);
    assert.match(body, /security definer\s+set search_path = ''/);
  }
  assert.match(sql, /primary key \(kind, item_id, person_id, day\)/);
  assert.match(sql, /revoke all on public\.counted_today from anon, authenticated;/);
  assert.doesNotMatch(sql, /update public\.(tracks|events) set (play|view)_count = 0|truncate|delete from public\.(tracks|events)/, 'counts already recorded are kept');
});
