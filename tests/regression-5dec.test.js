// Defects found in the regression pass of 5 Dec 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('an empty answer from the checkout is an error with a message, not a dead button', () => {
  const api = read('../src/tickets/api.js');
  assert.match(api, /if \(!data \|\| typeof data !== 'object'\) throw \{ code: '' \};/);
  // The ticket box then shows its general message.
  assert.match(read('../src/tickets/box.js'), /message\.textContent = checkoutErrorMessage\(problem\.code\);/);
  // And the payout screen still says it is the bank list that failed.
  assert.match(read('../src/screens/payouts.js'), /moneyErrorMessage\(error\?\.code \|\| 'banks_failed'\)/);
});
