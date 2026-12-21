// When Hosts are paid (owner's decisions, 21 Dec 2026; database: 056).
// No Host is paid before their event ends. After the end:
//   new      all of it 3 days after the end
//   trusted  80% 1, 2 or 3 hours after the end (an Admin's choice, default 1),
//            the rest 3 days after the end
//   paused   nothing until an Admin clears the Host
// The same numbers are in supabase/056_payouts_after_event.sql.

import { formatWhen } from '../events/rules.js';

export const PAYOUT_HOURS = [1, 2, 3];
export const DEFAULT_PAYOUT_HOURS = 1;
export const PAYOUT_FINAL_DAYS = 3;
export const PAYOUT_FIRST_PCT = 80;
export const TRUSTED_AFTER_EVENTS = 2;
export const RESERVE_PCT = 1;
export const RESERVE_CAP_CENTS = 2_000_000;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** "R1 520" style, for any whole number of cents (0 is "R0"). */
export function money(cents) {
  const value = Math.max(0, Math.round(Number(cents) || 0));
  const rands = Math.floor(value / 100);
  const rest = value % 100;
  return `R${String(rands).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/**
 * When each part of an event's money is paid to its Host.
 * @param {{ level: string, endsAt: string, hours?: number, owedCents: number }} input
 * @returns {{ part: 'first' | 'final', at: Date, cents: number }[]}
 */
export function payoutSteps({ level, endsAt, hours = DEFAULT_PAYOUT_HOURS, owedCents }) {
  const end = Date.parse(endsAt);
  const owed = Math.max(0, Math.trunc(Number(owedCents) || 0));
  const final = new Date(end + PAYOUT_FINAL_DAYS * DAY);
  if (level === 'trusted') {
    // The database rounds down the same way (owed * 80 / 100 in whole cents).
    const first = Math.floor((owed * PAYOUT_FIRST_PCT) / 100);
    const after = PAYOUT_HOURS.includes(Number(hours)) ? Number(hours) : DEFAULT_PAYOUT_HOURS;
    return [{ part: 'first', at: new Date(end + after * HOUR), cents: first }, { part: 'final', at: final, cents: owed - first }];
  }
  return [{ part: 'final', at: final, cents: owed }];
}

/** A Host level in a few words, for the Host. */
export function levelText(level) {
  if (level === 'trusted') return `Paid ${PAYOUT_FIRST_PCT}% soon after each event ends, the rest ${PAYOUT_FINAL_DAYS} days after`;
  if (level === 'paused') return 'Payouts are paused: plusespot will contact you';
  return `Paid ${PAYOUT_FINAL_DAYS} days after each event ends (faster after your first ${TRUSTED_AFTER_EVENTS} events)`;
}

/** A Host level as a short label, for Admins. */
export function levelLabel(level) {
  return { new: 'New', trusted: 'Trusted', paused: 'Paused', auto: 'Automatic' }[level] ?? 'New';
}

/** "about 1 hour after it ends", "about 2 hours after it ends". */
function hoursAfter(hours) {
  return `about ${hours} hour${hours === 1 ? '' : 's'} after it ends`;
}

/**
 * The line under a Host's event about its money, or null when there is none.
 * @param {{ level: string, ends_at: string, hours: number, held: boolean, owed_cents: number,
 *           paid_cents: number, debt_cents: number, sending_cents: number, done: boolean }} info
 * @param {number} [now]
 * @param {(iso: string) => string} [when]
 * @returns {{ text: string, tone: 'ok' | 'wait' | 'warn' } | null}
 */
export function hostPayoutLine(info, now = Date.now(), when = formatWhen) {
  if (!info) return null;
  const owed = Number(info.owed_cents) || 0;
  const paid = Number(info.paid_cents) || 0;
  const debt = Number(info.debt_cents) || 0;
  const sending = Number(info.sending_cents) || 0;
  if (owed <= 0) return null;
  const owedNote = debt > 0 ? ` (${money(debt)} went to what you owed plusespot)` : '';
  if (info.done || paid + debt >= owed) return { text: `Paid: ${money(paid)} to your bank${owedNote}.`, tone: 'ok' };
  if (info.held) return { text: `Your ${money(owed)} is on hold while plusespot checks something about this event. We will contact you.`, tone: 'warn' };
  if (info.level === 'paused') return { text: `Your ${money(owed)} is waiting: your payouts are paused until plusespot has spoken to you.`, tone: 'warn' };

  const ended = Date.parse(info.ends_at) <= now;
  const steps = payoutSteps({ level: info.level, endsAt: info.ends_at, hours: info.hours, owedCents: owed });
  if (!ended) {
    if (steps.length === 2) {
      return { text: `Your ${money(owed)} so far is paid after the event: ${money(steps[0].cents)} ${hoursAfter(Number(info.hours) || DEFAULT_PAYOUT_HOURS)}, ${money(steps[1].cents)} ${PAYOUT_FINAL_DAYS} days after (${when(steps[1].at.toISOString())}).`, tone: 'wait' };
    }
    return { text: `Your ${money(owed)} so far is paid ${PAYOUT_FINAL_DAYS} days after the event ends (${when(steps[0].at.toISOString())}).`, tone: 'wait' };
  }
  const parts = [];
  if (paid > 0) parts.push(`${money(paid)} paid${owedNote}`);
  if (sending > 0) parts.push(`${money(sending)} on its way to your bank`);
  const left = owed - paid - debt - sending;
  if (left > 0) {
    const next = steps.find((step) => step.at.getTime() > now) ?? steps[steps.length - 1];
    parts.push(next.at.getTime() > now ? `${money(left)} on ${when(next.at.toISOString())}` : `${money(left)} with the next payout run`);
  }
  return { text: `${parts.join(' · ')}.`, tone: 'wait' };
}

/** A payout's state, for Admins. */
export function payoutStatusText(status, holdReason) {
  if (status === 'held') {
    return { event_held: 'Held by an Admin', host_paused: 'Waiting: Host paused', too_many_failures: 'Waiting: 3 transfers failed' }[holdReason] ?? 'Held';
  }
  return { ready: 'Ready to send', sending: 'Sent to Paystack', paid: 'Paid', failed: 'Failed' }[status] ?? status;
}

/** What a log line says, for Admins. */
export function logText(row) {
  const who = row.automatic ? 'Automatic' : (row.admin_name || 'An Admin');
  const what = {
    hours: `payout ${row.old_value ?? '?'} → ${row.new_value} hour${row.new_value === '1' ? '' : 's'} after the end`,
    hold: 'payout held',
    release: row.new_value === 'released' ? 'payout released' : 'payout released (still waiting: Host paused)',
    level: `Host level ${levelLabel(row.old_value ?? 'auto')} → ${levelLabel(row.new_value)}`,
    debt: `Host owes ${money(Number(row.new_value))}`,
    reserve: `${money(Math.abs(Number(row.new_value)))} taken from the reserve`,
  }[row.what] ?? row.what;
  const about = [row.title, row.host_name].filter(Boolean).join(' · ');
  return `${who}: ${what}${about ? ` (${about})` : ''}${row.reason ? `. “${row.reason}”` : ''}`;
}

/** Turn a payout Admin error into a sentence. */
export function payoutErrorMessage(code) {
  return {
    admins_only: 'Only Admins can do this.',
    reason_needed: 'Write a short reason (3 to 300 characters). It goes in the log.',
    bad_hours: 'Choose 1, 2 or 3 hours.',
    bad_level: 'Choose a level.',
    bad_amount: 'Type an amount in rands, more than R0.',
    unknown_event: 'That event was not found.',
    unknown_host: 'That Host was not found.',
    unknown_debt: 'That debt is already paid.',
    reserve_empty: 'The reserve is empty.',
  }[code] ?? 'That did not work. Please try again.';
}
