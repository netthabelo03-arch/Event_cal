// Admin Payouts (056): when each Host is paid after their event, and the
// controls: payout hours (1, 2 or 3 after the end), hold and release, Host
// levels, money Hosts owe, the reserve, and the log of every change.
// Admins only (every database function here refuses anyone else).

import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, whileBusy } from '../dom.js';
import { formatWhen } from '../events/rules.js';
import { loadAdminPayouts, setPayoutHours, holdPayout, releasePayout, setHostLevel, addDebt, coverDebt, randsTyped } from '../admin/payouts.js';
import { PAYOUT_HOURS, money, levelLabel, payoutSteps, payoutStatusText, logText, payoutErrorMessage } from '../rules/payouts.js';

/**
 * A small "reason + confirm" form under a button: every Admin change needs a
 * reason, which goes in the log.
 */
function reasonForm(label, placeholder, onConfirm, { danger = false, extra = [] } = {}) {
  const open = el('button', { type: 'button', class: `button button--small ${danger ? 'button--danger' : 'button--quiet'}`, text: label });
  const box = el('div', { class: 'pay-reason' }, [open]);
  open.addEventListener('click', () => {
    const input = el('input', { class: 'input', type: 'text', maxlength: '300', placeholder, 'aria-label': 'Reason (goes in the log)' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const ok = el('button', { type: 'button', class: `button button--small ${danger ? 'button--danger' : 'button--primary'}`, text: label });
    const cancel = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Cancel' });
    cancel.addEventListener('click', () => box.replaceChildren(open));
    ok.addEventListener('click', () => whileBusy(ok, 'Saving…', async () => {
      problem.hidden = true;
      try {
        await onConfirm(input.value, ...extra.map((field) => field.value));
      } catch (error) {
        problem.textContent = payoutErrorMessage(error?.code);
        problem.hidden = false;
      }
    }));
    box.replaceChildren(...extra, input, problem, el('div', { class: 'confirm-row' }, [cancel, ok]));
    (extra[0] ?? input).focus();
  });
  return box;
}

function eventRow(item, reload, now) {
  const steps = payoutSteps({ level: item.level, endsAt: item.ends_at, hours: item.hours, owedCents: item.owed_cents });
  const ended = Date.parse(item.ends_at) <= now;
  const plan = steps.map((step) => `${money(step.cents)} ${step.at.getTime() > now ? `on ${formatWhen(step.at.toISOString())}` : 'due'}`).join(' · ');
  const state = [];
  if (item.held) state.push(el('span', { class: 'chip chip--bad', text: 'Held' }));
  if (item.level === 'paused') state.push(el('span', { class: 'chip chip--bad', text: 'Host paused' }));
  if (Number(item.failed) > 0) state.push(el('span', { class: 'chip chip--waiting', text: `${item.failed} failed transfer${Number(item.failed) === 1 ? '' : 's'}` }));
  if (!item.bank_ready) state.push(el('span', { class: 'chip chip--waiting', text: 'No bank details' }));

  const hours = el('select', { class: 'input input--small', 'aria-label': 'Pay the first part how long after the end' },
    PAYOUT_HOURS.map((h) => el('option', { value: String(h), text: `${h} hour${h === 1 ? '' : 's'} after the end` })));
  hours.value = String(item.hours);
  hours.disabled = item.level !== 'trusted';
  hours.title = item.level === 'trusted' ? '' : 'Only Trusted Hosts are paid within hours; others are paid 3 days after the end.';
  const hoursNote = el('span', { class: 'event-row__meta', role: 'status' });
  hours.addEventListener('change', async () => {
    hours.disabled = true;
    try {
      await setPayoutHours(item.id, Number(hours.value));
      hoursNote.textContent = 'Saved';
      reload();
    } catch (error) {
      hoursNote.textContent = payoutErrorMessage(error?.code);
      hours.value = String(item.hours);
      hours.disabled = false;
    }
  });

  const hold = item.held
    ? reasonForm('Release payout', 'Why it can go now', async (reason) => { await releasePayout(item.id, reason); reload(); })
    : reasonForm('Hold payout', 'Why it must wait (for example complaints)', async (reason) => { await holdPayout(item.id, reason); reload(); }, { danger: true });
  const level = el('select', { class: 'input input--small', 'aria-label': 'Host level' },
    ['auto', 'new', 'trusted', 'paused'].map((value) => el('option', { value, text: value === 'auto' ? 'Automatic' : levelLabel(value) })));
  const levelForm = reasonForm('Change Host level', 'Why', async (reason, chosen) => { await setHostLevel(item.host_id, chosen, reason); reload(); }, { extra: [level] });
  const failedRetry = Number(item.failed) >= 3 && !item.held
    ? [reasonForm('Try the transfer again', 'What was fixed', async (reason) => { await releasePayout(item.id, reason); reload(); })]
    : [];

  return el('article', { class: 'pay-row' }, [
    el('div', { class: 'pay-row__head' }, [
      el('div', {}, [
        el('a', { href: `#/event/${item.id}`, class: 'event-row__title', text: item.title }),
        el('p', { class: 'event-row__meta', text: `${item.host_name || 'Host'} · ${levelLabel(item.level)} · ${ended ? 'ended' : 'ends'} ${formatWhen(item.ends_at)}` }),
      ]),
      el('div', { class: 'pay-row__chips' }, state),
    ]),
    el('p', { class: 'pay-row__money' }, [
      el('strong', { text: `${money(item.owed_cents)} to the Host` }),
      ` · paid ${money(item.paid_cents)}`,
      ...(Number(item.debt_cents) > 0 ? [` · ${money(item.debt_cents)} to debts`] : []),
      ...(Number(item.held_cents) > 0 ? [` · ${money(item.held_cents)} waiting`] : []),
    ]),
    el('p', { class: 'event-row__meta', text: `Plan: ${plan}` }),
    ...(item.held && item.hold_reason ? [el('p', { class: 'event-row__meta', text: `Held: “${item.hold_reason}”` })] : []),
    el('div', { class: 'pay-row__controls' }, [hours, hoursNote, hold, levelForm, ...failedRetry]),
  ]);
}

function debtsCard(data, reload) {
  const hosts = new Map();
  for (const item of data.events) hosts.set(item.host_id, item.host_name || 'Host');
  for (const host of data.hosts) hosts.set(host.host_id, host.name || hosts.get(host.host_id) || 'Host');
  for (const debt of data.debts) hosts.set(debt.host_id, debt.name || hosts.get(debt.host_id) || 'Host');

  const rows = data.debts.map((debt) => el('div', { class: 'pay-debt' }, [
    el('p', { class: 'event-row__title', text: `${debt.name || 'Host'} owes ${money(debt.cents - debt.recovered_cents)}` }),
    el('p', { class: 'event-row__meta', text: `${debt.reason} · ${formatWhen(debt.at)}${debt.recovered_cents > 0 ? ` · ${money(debt.recovered_cents)} already taken from payouts` : ''}` }),
    reasonForm('Cover from the reserve', 'Why plusespot writes it off', async (reason) => { await coverDebt(debt.id, reason); reload(); }),
  ]));

  const host = el('select', { class: 'input input--small', 'aria-label': 'Host' }, [
    el('option', { value: '', text: 'Choose a Host' }),
    ...[...hosts].map(([id, name]) => el('option', { value: id, text: name })),
  ]);
  const amount = el('input', { class: 'input input--small', type: 'text', inputmode: 'decimal', placeholder: 'Amount, for example R250', 'aria-label': 'Amount in rands' });
  const add = reasonForm('Record money a Host owes', 'What for (for example chargeback on an order)', async (reason, hostId, typed) => {
    const cents = randsTyped(typed);
    if (!hostId) throw { code: 'unknown_host' };
    if (!cents) throw { code: 'bad_amount' };
    await addDebt(hostId, null, cents, reason);
    reload();
  }, { extra: [host, amount] });

  return el('section', { class: 'admin-card', 'aria-labelledby': 'pay-debts' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'pay-debts', class: 'admin-card__title', text: 'Money Hosts owe plusespot' }),
      el('span', { class: 'event-row__meta', text: 'Taken from their next payouts first. If what is waiting for them cannot cover it, they are paused.' }),
    ]),
    ...(rows.length ? rows : [el('p', { class: 'event-row__meta', text: 'Nobody owes plusespot anything.' })]),
    add,
  ]);
}

function hostsCard(data, reload) {
  return el('section', { class: 'admin-card', 'aria-labelledby': 'pay-hosts' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'pay-hosts', class: 'admin-card__title', text: 'Hosts with a set level' }),
      el('span', { class: 'event-row__meta', text: 'Everyone else is worked out by itself: Trusted after 2 finished events.' }),
    ]),
    ...(data.hosts.length === 0 ? [el('p', { class: 'event-row__meta', text: 'None.' })] : data.hosts.map((host) => {
      const level = el('select', { class: 'input input--small', 'aria-label': 'New level' },
        ['auto', 'new', 'trusted', 'paused'].map((value) => el('option', { value, text: value === 'auto' ? 'Automatic' : levelLabel(value) })));
      return el('div', { class: 'pay-debt' }, [
        el('p', { class: 'event-row__title', text: `${host.name || 'Host'}: ${levelLabel(host.level)}` }),
        el('p', { class: 'event-row__meta', text: `${host.by_admin ? 'Set by an Admin' : 'Set automatically'} · “${host.reason}” · ${formatWhen(host.at)}` }),
        reasonForm('Change level', 'Why', async (reason, chosen) => { await setHostLevel(host.host_id, chosen, reason); reload(); }, { extra: [level] }),
      ]);
    })),
  ]);
}

function recentCard(data) {
  return el('section', { class: 'admin-card', 'aria-labelledby': 'pay-recent' }, [
    el('div', { class: 'admin-card__head' }, [el('h2', { id: 'pay-recent', class: 'admin-card__title', text: 'Latest payouts' })]),
    ...(data.recent.length === 0 ? [el('p', { class: 'event-row__meta', text: 'No payouts yet.' })] : data.recent.map((p) => el('p', { class: 'pay-line' }, [
      el('span', { text: `${p.title} · ${p.part === 'first' ? 'first part' : 'final part'}` }),
      el('span', { class: 'pay-line__money', text: `${money(p.net_cents)}${p.debt_cents > 0 ? ` (+${money(p.debt_cents)} to debts)` : ''}` }),
      el('span', { class: `chip ${p.status === 'paid' ? 'chip--good' : p.status === 'failed' || p.status === 'held' ? 'chip--bad' : 'chip--waiting'}`, text: payoutStatusText(p.status, p.hold_reason) }),
      ...(p.failure ? [el('span', { class: 'event-row__meta', text: p.failure })] : []),
    ]))),
  ]);
}

function logCard(data) {
  return el('section', { class: 'admin-card', 'aria-labelledby': 'pay-log' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'pay-log', class: 'admin-card__title', text: 'Log' }),
      el('span', { class: 'event-row__meta', text: 'Every change, who made it and why' }),
    ]),
    ...(data.log.length === 0 ? [el('p', { class: 'event-row__meta', text: 'No changes yet.' })]
      : data.log.map((row) => el('p', { class: 'pay-log' }, [el('span', { class: 'event-row__meta', text: formatWhen(row.at) }), ` ${logText(row)}`]))),
  ]);
}

export async function renderAdminPayouts({ session }) {
  const { profile, admin } = await loadViewer(session);
  const bar = topBar({ profile, session, admin });
  const back = linkTo('#/admin', 'Back to Admin overview');
  back.className = 'text-link';
  const title = el('h1', { class: 'title admin-head__title', text: 'Payouts' });
  if (!admin) return [bar, title, el('p', { class: 'notice', text: 'This page is for admins only.' })];

  const body = el('div', { class: 'pay-body' });
  const reload = async () => {
    let data;
    try {
      data = await loadAdminPayouts();
    } catch (error) {
      body.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: payoutErrorMessage(error?.code) }));
      return;
    }
    const now = Date.parse(data.now) || Date.now();
    const reserve = Number(data.reserve_cents);
    const cap = Number(data.reserve_cap_cents);
    const waiting = data.events.reduce((sum, item) => sum + Number(item.owed_cents) - Number(item.paid_cents) - Number(item.debt_cents), 0);
    body.replaceChildren(
      el('div', { class: 'admin-stats' }, [
        el('div', { class: 'admin-stat' }, [el('span', { class: 'admin-stat__label', text: 'Waiting to be paid' }), el('span', { class: 'admin-stat__value', text: money(waiting) }), el('span', { class: 'admin-stat__note', text: `${data.events.length} event${data.events.length === 1 ? '' : 's'}` })]),
        el('div', { class: 'admin-stat' }, [el('span', { class: 'admin-stat__label', text: 'Held' }), el('span', { class: 'admin-stat__value', text: String(data.events.filter((item) => item.held || item.level === 'paused').length) }), el('span', { class: 'admin-stat__note', text: 'events waiting for an Admin' })]),
        el('div', { class: 'admin-stat' }, [el('span', { class: 'admin-stat__label', text: 'Reserve' }), el('span', { class: 'admin-stat__value', text: money(reserve) }), el('span', { class: 'admin-stat__note', text: reserve >= cap ? `full (${money(cap)})` : `of ${money(cap)}` })]),
        el('div', { class: 'admin-stat' }, [el('span', { class: 'admin-stat__label', text: 'Owed by Hosts' }), el('span', { class: 'admin-stat__value', text: money(data.debts.reduce((sum, d) => sum + d.cents - d.recovered_cents, 0)) }), el('span', { class: 'admin-stat__note', text: `${data.debts.length} open` })]),
      ]),
      el('section', { class: 'admin-card', 'aria-labelledby': 'pay-events' }, [
        el('div', { class: 'admin-card__head' }, [
          el('h2', { id: 'pay-events', class: 'admin-card__title', text: 'Events being paid' }),
          el('span', { class: 'event-row__meta', text: 'Nobody is paid before the end. New Hosts: 3 days after. Trusted: 80% 1–3 hours after (you choose), the rest 3 days after.' }),
        ]),
        ...(data.events.length === 0 ? [el('p', { class: 'event-row__meta', text: 'No events with ticket money waiting.' })] : data.events.map((item) => eventRow(item, reload, now))),
      ]),
      debtsCard(data, reload),
      hostsCard(data, reload),
      recentCard(data),
      logCard(data),
    );
  };
  await reload();
  return [bar, back, el('header', { class: 'admin-head' }, [el('div', {}, [el('p', { class: 'admin-head__date', text: 'Admin' }), title])]), body];
}
