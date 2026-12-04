// Cell numbers on accounts (043): built 4 Dec 2026, switched off until launch (to-do F2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanCell, checkCell, maskCell, maskEmail, cleanCode, cellErrorMessage } from '../src/account/cell.js';
import { CELL_NUMBERS } from '../src/config.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a cell number is kept one way, however it is typed', () => {
  for (const typed of ['082 555 0148', '0825550148', '82 555 0148', '+27 82 555 0148', '27825550148', '0027 82 555 0148', '(082) 555-0148']) {
    assert.equal(cleanCell(typed), '+27825550148', typed);
  }
  for (const typed of ['', '12345', '011 555 0148', '082 555 014', '082 555 01488', '+1 202 555 0148', 'abc']) {
    assert.equal(cleanCell(typed), null, typed);
  }
  assert.equal(checkCell(''), 'Enter your cell number.');
  assert.equal(checkCell('011 555 0148'), 'Enter a South African cell number, like 082 555 0148.');
  assert.equal(checkCell('082 555 0148'), null);
});

test('the number and the email are shown masked', () => {
  assert.equal(maskCell('+27825550148'), '+27 •• ••• 0148');
  assert.equal(maskCell(null), '');
  assert.equal(maskEmail('thabelo@example.com'), 't•••••o@example.com');
  assert.equal(maskEmail('ab@example.com'), 'a•@example.com');
  assert.equal(maskEmail('nonsense'), '');
  assert.equal(cleanCode(' 48 2-91 7x9'), '482917');
});

test('each way saving can fail has its own words', () => {
  assert.match(cellErrorMessage({ message: 'cell_taken' }), /already used on another account/);
  assert.match(cellErrorMessage({ code: '23505' }), /already used on another account/);
  assert.match(cellErrorMessage({ message: 'code_needed' }), /Confirm the code/);
  assert.match(cellErrorMessage({ message: 'Token has expired or is invalid' }), /not right, or it has expired/);
  assert.match(cellErrorMessage({}), /did not work/);
});

test('043: one number per account, private, changed only after an emailed code', () => {
  const sql = read('../supabase/043_cell_numbers.sql').replace(/^--.*$/gm, '');
  assert.match(sql, /create unique index if not exists profiles_cell_once on public\.profiles \(cell\) where cell is not null;/, 'one number, one account');
  assert.doesNotMatch(sql, /primary key/, 'the account id stays the key; the number is unique, so it can change');
  assert.doesNotMatch(sql, /grant (select|update)[^;]*cell/, 'nobody is given the column to write; only its owner reads their row');
  assert.match(sql, /if not public\.code_confirmed_recently\(\) then raise exception 'code_needed'/);
  assert.match(sql, /proof ->> 'method' = 'otp'\s+and \(proof ->> 'timestamp'\)::bigint > extract\(epoch from now\(\)\)::bigint - 600/, 'a code confirmed in the last 10 minutes');
  assert.match(sql, /if exists \(select 1 from public\.profiles p where p\.id = v_user and p\.cell is not null\) then\s+raise exception 'cell_already_set'/, 'adding is only for accounts without a number');
  assert.match(sql, /revoke all on function public\.change_my_cell\(text\) from public, anon;/);
  assert.match(sql, /returns boolean[\s\S]{0,200}select exists \(select 1 from public\.profiles p where p\.cell = p_cell/, 'cell_taken answers yes or no, never whose');
});

test('switched off until launch: the forms are unchanged, and the to-do list says how to switch it on', () => {
  assert.equal(CELL_NUMBERS, false);
  assert.match(read('../src/screens/signup.js'), /const cell = CELL_NUMBERS \? field\(/);
  assert.match(read('../src/screens/profile.js'), /const cellBox = CELL_NUMBERS \? await cellSection\(session\) : null;/);
  assert.match(read('../src/screens/profile.js'), /await confirmCellCode\(email, code\.value\);\n\s+askForNumber\(\);/, 'the new number is asked for only after the code');
  const todo = read('../supabase/044_todo_cell_numbers.sql');
  assert.match(todo, /'F2', 'Planned features', 'Switch on cell numbers at sign-up \(built, switched off\)'/);
  assert.match(todo, /Run supabase\/043_cell_numbers\.sql/);
  assert.match(todo, /Set CELL_NUMBERS to true in src\/config\.js/);
});
