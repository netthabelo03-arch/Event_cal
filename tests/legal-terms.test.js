// Terms and Privacy that protect plusespot as far as the law allows (5 Dec 2026). Still a draft for a lawyer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TERMS, PRIVACY, LEGAL_STATUS } from '../src/screens/legal.js';

const part = (sections, heading) => sections.find(([name]) => name === heading);
const words = (section) => section[1].join(' ');

test('the Terms say plusespot is the marketplace, not the organiser, and limit its liability within the law', () => {
  assert.match(words(part(TERMS, 'Tickets')), /does not organise, run, secure or insure any event/);
  const limits = part(TERMS, 'Limits on what plusespot is responsible for');
  assert.equal(limits[2]?.notice, true, 'boxed, so it cannot be missed');
  assert.match(words(limits), /the most plusespot can be held liable for .* is the total of the fees plusespot itself kept/);
  assert.match(words(limits), /Nothing in these terms limits liability for gross negligence or deliberate wrongdoing/, 'the law does not allow more');
  assert.match(words(limits), /Consumer Protection Act/);
  assert.equal(part(TERMS, 'What Hosts and Artists must make good')[2]?.notice, true);
});

test('money: fees are earned when paid, the Host carries cancellations and chargebacks, fee changes need 30 days', () => {
  const money = words(part(TERMS, 'Money: fees, payouts and what Hosts owe'));
  assert.match(money, /5% of each ticket, the booking fee and the price of a boost are earned when the payment is made/);
  assert.match(money, /the full refund to every buyer is the Host's debt/);
  assert.match(money, /responsible for card disputes \(chargebacks\)/);
  assert.match(money, /shown it on plusespot for 30 days/);
  assert.match(money, /paid to the Host's bank account by Paystack/, 'says how Hosts are really paid');
});

test('faith: every belief treated alike, no endorsement, no hate, and no record of anyone\'s religion', () => {
  const faith = words(part(TERMS, 'Faith, belief and culture'));
  assert.match(faith, /every faith, belief and culture, and of none\. We treat them alike/);
  assert.match(faith, /does not mean plusespot shares or supports its message/);
  assert.match(faith, /attacks, mocks or stirs up hatred/);
  assert.match(words(part(PRIVACY, 'Faith and belief')), /do not ask for your religion or beliefs and do not keep a record of them/);
});

test('privacy: lawful grounds, alerts only after yes, records kept as the law requires; still a draft', () => {
  assert.match(words(part(PRIVACY, 'Why the law allows us to use it')), /legitimate interest that does not override your rights/);
  assert.match(words(part(PRIVACY, 'Messages from plusespot')), /sent only after you say yes/);
  assert.match(words(part(PRIVACY, 'When we share or keep information without asking again')), /for as long as the law requires/);
  assert.match(words(part(PRIVACY, 'Your choices')), /Information Regulator/, 'the right to complain stays');
  assert.match(LEGAL_STATUS, /12 December 2026.*reviewed by a lawyer/);
});
