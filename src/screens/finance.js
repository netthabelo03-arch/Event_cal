// Finance for Admins: what plusespot received (ticket fees, boosts), what it
// used (running costs, card fees on boosts), what it kept, where ticket money
// went, the last 6 months, and every item, with a download for an accountant.

import { friendlyAuthError } from '../auth/errors.js';
import { loadViewer } from '../viewer.js';
import { topBar } from '../usermenu.js';
import { el, linkTo, whileBusy } from '../dom.js';
import { rand } from '../admin/queue.js';
import { FINANCE_PERIODS, COST_CATEGORIES, periodRange, rangeLabel, joburgToday, randsToCents, itemText, loadFinance, addCost, removeCost } from '../admin/finance.js';
import { statementWorkbook } from '../admin/statement.js';

/** "R48,350" for whole rands, "R30.00" style only in the list (exact amounts). */
function exact(cents) {
  const value = Math.abs(Number(cents) || 0) / 100;
  return `R${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pct(part, whole) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '';
}

function totals(f) {
  const received = Number(f.received_cents);
  const used = Number(f.used_cents);
  const kept = received - used;
  const before = Number(f.prev_kept_cents);
  const diff = kept - before;
  return el('section', { class: 'fin-totals', 'aria-label': 'Totals' }, [
    el('div', { class: 'fin-total fin-total--in' }, [
      el('span', { class: 'fin-total__label', text: '↑ Money received' }),
      el('span', { class: 'fin-total__value', text: rand(received) }),
      el('span', { class: 'fin-total__note', text: `Ticket fees ${rand(f.ticket_fee_cents)} · Boosts ${rand(f.boost_cents)}` }),
    ]),
    el('div', { class: 'fin-total fin-total--out' }, [
      el('span', { class: 'fin-total__label', text: '↓ Money used' }),
      el('span', { class: 'fin-total__value', text: rand(used) }),
      el('span', { class: 'fin-total__note', text: `Running costs ${rand(f.cost_cents)} · Card fees on boosts ${rand(f.boost_card_fee_cents)}` }),
    ]),
    el('div', { class: 'fin-total fin-total--kept' }, [
      el('span', { class: 'fin-total__label', text: 'plusespot kept' }),
      el('span', { class: 'fin-total__value', text: `${kept < 0 ? '−' : ''}${rand(Math.abs(kept))}` }),
      el('span', { class: 'fin-total__note', text: `${received > 0 ? `${pct(Math.max(kept, 0), received)} of what came in · ` : ''}${diff === 0 ? 'same as the period before' : `${diff > 0 ? '▲' : '▼'} ${rand(Math.abs(diff))} on the period before`}` }),
    ]),
  ]);
}

function flow(f) {
  const paid = Number(f.buyers_paid_cents);
  const part = (cents, cls) => el('span', { class: `fin-flow__part ${cls}`, style: `width:${paid > 0 ? (Number(cents) / paid) * 100 : 0}%` });
  const col = (label, cents, note, cls) => el('div', { class: 'fin-flow__col' }, [
    el('span', { class: 'fin-flow__label' }, [...(cls ? [el('span', { class: `fin-key ${cls}`, 'aria-hidden': 'true' })] : []), label]),
    el('span', { class: `fin-flow__value${cls === 'fin-key--ours' ? ' fin-flow__value--ours' : ''}`, text: rand(cents) }),
    el('span', { class: 'fin-flow__note', text: note }),
  ]);
  return el('section', { class: 'admin-card', 'aria-labelledby': 'fin-flow' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'fin-flow', class: 'admin-card__title', text: 'Where ticket money went' }),
      el('span', { class: 'event-row__meta', text: 'Ticket money waits in plusespot\'s Paystack balance until each event ends; Hosts are then paid by transfer (see Payouts).' }),
    ]),
    el('div', { class: 'fin-flow__bar', role: 'img', 'aria-label': `Buyers paid ${rand(paid)}: card fees ${rand(f.card_fee_cents)}, hosts ${rand(f.hosts_share_cents)}, plusespot ${rand(f.ticket_fee_cents)}` }, [
      part(f.card_fee_cents, 'fin-key--card'), part(f.hosts_share_cents, 'fin-key--hosts'), part(f.ticket_fee_cents, 'fin-key--ours'),
    ]),
    el('div', { class: 'fin-flow__cols' }, [
      col('Buyers paid', paid, `${f.tickets} tickets · ${f.orders} orders`, ''),
      col('Card fees (Paystack)', f.card_fee_cents, 'paid by buyers', 'fin-key--card'),
      col("Hosts' share", f.hosts_share_cents, `to ${f.hosts} ${Number(f.hosts) === 1 ? 'host' : 'hosts'}`, 'fin-key--hosts'),
      col('plusespot 5%', f.ticket_fee_cents, 'our ticket fee', 'fin-key--ours'),
    ]),
    ...(Number(f.refunds) > 0 ? [el('p', { class: 'event-row__meta', text: `Refunded to buyers: ${rand(f.refunded_cents)} on ${f.refunds} ${Number(f.refunds) === 1 ? 'order' : 'orders'}. A refunded order earns plusespot nothing, so it is not counted above.` })] : []),
  ]);
}

function line(title, cents, note, share) {
  return el('div', { class: 'fin-line' }, [
    el('span', { class: 'fin-line__title', text: title }),
    el('span', { class: 'fin-line__value', text: rand(cents) }),
    el('span', { class: 'fin-line__note', text: note }),
    el('span', { class: 'fin-line__share', text: share }),
  ]);
}

function received(f) {
  const total = Number(f.received_cents);
  const days = f.boosts_by_days ?? {};
  const boostNote = Number(f.boosts) === 0 ? 'none yet' : [7, 3, 1].filter((d) => days[d]).map((d) => `${days[d]} × ${d} ${d === 1 ? 'day' : 'days'}`).join(' · ');
  return el('section', { class: 'admin-card', 'aria-labelledby': 'fin-in' }, [
    el('div', { class: 'admin-card__head' }, [el('h2', { id: 'fin-in', class: 'admin-card__title fin-in', text: 'Money received' }), el('strong', { text: rand(total) })]),
    line('Ticket fees (5%)', f.ticket_fee_cents, `from ${f.orders} paid ${Number(f.orders) === 1 ? 'order' : 'orders'}`, pct(Number(f.ticket_fee_cents), total)),
    line('Boosts', f.boost_cents, boostNote, pct(Number(f.boost_cents), total)),
    ...((f.top_events ?? []).length > 0 ? [
      el('span', { class: 'fin-sub', text: 'Biggest earners' }),
      ...f.top_events.map((event) => el('div', { class: 'fin-earner' }, [
        el('span', {}, [linkTo(`#/event/${event.id}`, event.title), el('span', { class: 'event-row__meta', text: event.boosted ? ' · fee + boost' : ' · fee' })]),
        el('strong', { text: rand(event.cents) }),
      ])),
    ] : []),
  ]);
}

function used(f, onAdded) {
  const total = Number(f.used_cents);
  const cats = Object.entries(f.costs_by_category ?? {}).sort((a, b) => b[1] - a[1]).map(([name]) => name).join(' · ');
  const form = costForm(onAdded);
  const open = el('button', { type: 'button', class: 'button button--quiet fin-add', 'aria-expanded': 'false', text: '+ Add a cost' });
  open.addEventListener('click', () => {
    form.hidden = !form.hidden;
    open.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) form.querySelector('input')?.focus();
  });
  return el('section', { class: 'admin-card', 'aria-labelledby': 'fin-out' }, [
    el('div', { class: 'admin-card__head' }, [el('h2', { id: 'fin-out', class: 'admin-card__title fin-out', text: 'Money used' }), el('strong', { text: rand(total) })]),
    line('Running costs', f.cost_cents, cats || 'none added for this period', pct(Number(f.cost_cents), total)),
    line('Card fees on boosts', f.boost_card_fee_cents, 'Paystack, estimated', pct(Number(f.boost_card_fee_cents), total)),
    open,
    form,
  ]);
}

function costForm(onAdded) {
  const day = el('input', { id: 'cost-day', type: 'date', class: 'input', value: joburgToday(), required: '' });
  const what = el('input', { id: 'cost-what', type: 'text', class: 'input', maxlength: '80', placeholder: 'e.g. Supabase monthly plan', required: '' });
  const category = el('select', { id: 'cost-cat', class: 'input' }, COST_CATEGORIES.map((name) => el('option', { value: name, text: name })));
  const amount = el('input', { id: 'cost-amount', type: 'text', class: 'input', inputmode: 'decimal', placeholder: 'R0.00', required: '' });
  const problem = el('p', { class: 'field__error', role: 'alert' });
  problem.hidden = true;
  const save = el('button', { type: 'submit', class: 'button button--primary', text: 'Add cost' });
  const field = (input, label) => el('div', { class: 'field' }, [el('label', { for: input.id, class: 'field__label', text: label }), input]);
  const form = el('form', { class: 'fin-form' }, [
    el('div', { class: 'fin-form__grid' }, [field(what, 'What'), field(category, 'Kind'), field(amount, 'Amount (R)'), field(day, 'Date')]),
    problem,
    save,
  ]);
  form.hidden = true;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    problem.hidden = true;
    const cents = randsToCents(amount.value);
    if (!what.value.trim()) { problem.textContent = 'Say what the cost is for.'; problem.hidden = false; return; }
    if (cents === null) { problem.textContent = 'Type the amount in rands, like 450 or 450.50.'; problem.hidden = false; return; }
    await whileBusy(save, 'Adding…', async () => {
      try {
        await addCost({ spentOn: day.value || joburgToday(), what: what.value, category: category.value, cents });
        onAdded();
      } catch (error) {
        problem.textContent = friendlyAuthError(error);
        problem.hidden = false;
      }
    });
  });
  return form;
}

function months(f) {
  const list = f.months ?? [];
  const most = Math.max(1, ...list.flatMap((month) => [Number(month.received_cents), Number(month.used_cents)]));
  const name = (iso) => new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', month: 'short' }).format(new Date(`${iso}T00:00:00Z`));
  const bar = (cents, cls) => el('span', { class: `fin-months__bar ${cls}`, style: `height:${Math.max(Number(cents) > 0 ? 3 : 0, Math.round((Number(cents) / most) * 100))}%`, title: rand(cents) });
  return el('section', { class: 'admin-card', 'aria-labelledby': 'fin-months' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { id: 'fin-months', class: 'admin-card__title', text: 'Received and used, by month' }),
      el('span', { class: 'fin-legend' }, [
        el('span', {}, [el('span', { class: 'fin-key fin-key--in', 'aria-hidden': 'true' }), 'Received']),
        el('span', {}, [el('span', { class: 'fin-key fin-key--out', 'aria-hidden': 'true' }), 'Used']),
      ]),
    ]),
    el('div', { class: 'fin-months', role: 'img', 'aria-label': list.map((month) => `${name(month.month)}: received ${rand(month.received_cents)}, used ${rand(month.used_cents)}`).join('; ') },
      list.map((month) => el('div', { class: 'fin-months__col' }, [
        el('div', { class: 'fin-months__bars' }, [bar(month.received_cents, 'fin-key--in'), bar(month.used_cents, 'fin-key--out')]),
        el('span', { class: 'fin-months__name', text: name(month.month) }),
      ]))),
  ]);
}

function ledger(f, onRemoved) {
  const all = f.items ?? [];
  let show = 'all';
  const body = el('tbody');
  const more = el('button', { type: 'button', class: 'text-link fin-more', text: 'Show more' });
  let limit = 25;
  const filters = el('div', { class: 'fin-filters', role: 'group', 'aria-label': 'Show' });
  function draw() {
    const list = all.filter((item) => show === 'all' || (show === 'in' ? Number(item.cents) > 0 : Number(item.cents) < 0));
    body.replaceChildren(...list.slice(0, limit).map((item) => {
      const { type, what } = itemText(item);
      const when = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', ...(item.kind === 'cost' ? {} : { hour: '2-digit', minute: '2-digit' }) }).format(new Date(item.at));
      const incoming = Number(item.cents) > 0;
      const cells = [
        el('td', { class: 'fin-ledger__when', text: when }),
        el('td', {}, [el('span', { class: `fin-tag ${incoming ? 'fin-tag--in' : 'fin-tag--out'}`, text: type })]),
        el('td', { text: what }),
        el('td', { class: `fin-ledger__amount ${incoming ? 'fin-in' : 'fin-out'}`, text: `${incoming ? '+' : '−'}${exact(item.cents)}` }),
      ];
      if (item.kind === 'cost' && item.cost_id) {
        const remove = el('button', { type: 'button', class: 'text-link fin-remove', 'aria-label': `Remove the cost ${what}`, text: 'Remove' });
        remove.addEventListener('click', async () => {
          if (!window.confirm(`Remove the cost "${what}" (${exact(item.cents)})? This can't be undone.`)) return;
          await whileBusy(remove, 'Removing…', async () => {
            try {
              await removeCost(item.cost_id);
              onRemoved();
            } catch (error) {
              remove.textContent = friendlyAuthError(error);
            }
          });
        });
        cells[2].append(' ', remove);
      }
      return el('tr', {}, cells);
    }));
    more.hidden = list.length <= limit;
    filters.replaceChildren(...[['all', 'All'], ['in', 'Received'], ['out', 'Used']].map(([id, name]) => {
      const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(show === id), text: name });
      button.addEventListener('click', () => { show = id; limit = 25; draw(); });
      return button;
    }));
  }
  more.addEventListener('click', () => { limit += 50; draw(); });
  draw();
  return el('section', { class: 'admin-card', 'aria-labelledby': 'fin-ledger' }, [
    el('div', { class: 'admin-card__head' }, [el('h2', { id: 'fin-ledger', class: 'admin-card__title', text: 'Every rand, newest first' }), filters]),
    all.length === 0
      ? el('p', { class: 'event-row__meta', text: 'Nothing received or used in this period yet.' })
      : el('div', { class: 'admin-table-box' }, [el('table', { class: 'admin-table fin-ledger' }, [
        el('thead', {}, [el('tr', {}, ['Date', 'Type', 'What', 'Amount'].map((name) => el('th', { scope: 'col', text: name })))]),
        body,
      ])]),
    more,
  ]);
}

export async function renderFinance({ session }) {
  const { profile, admin } = await loadViewer(session);
  const bar = topBar({ profile, session, admin });
  const back = linkTo('#/admin', 'Back to Admin overview');
  back.className = 'text-link';
  if (!admin) return [bar, el('h1', { class: 'title', text: 'Finance' }), el('p', { class: 'notice', text: 'This page is for admins only.' })];

  let period = 'month';
  try { period = sessionStorage.getItem('plusespot.finance-period') || 'month'; } catch { period = 'month'; }
  const dates = el('p', { class: 'admin-head__date' });
  const periods = el('div', { class: 'admin-periods', role: 'group', 'aria-label': 'Period' });
  const download = el('button', { type: 'button', class: 'button button--quiet fin-download', text: 'Download statement (Excel)' });
  const body = el('div', { class: 'fin-body' });
  let current = null;

  download.addEventListener('click', () => {
    if (!current) return;
    const blob = new Blob([statementWorkbook(current, joburgToday())], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = el('a', { href: URL.createObjectURL(blob), download: `plusespot finance statement ${current.from} to ${current.to}.xlsx` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  async function draw() {
    const range = periodRange(period, joburgToday());
    dates.textContent = rangeLabel(range);
    periods.replaceChildren(...FINANCE_PERIODS.map((choice) => {
      const button = el('button', { type: 'button', class: 'pill', 'aria-pressed': String(choice.id === period), text: choice.name });
      button.addEventListener('click', () => {
        period = choice.id;
        try { sessionStorage.setItem('plusespot.finance-period', period); } catch { /* private mode */ }
        draw();
      });
      return button;
    }));
    try {
      current = await loadFinance(range);
    } catch (error) {
      current = null;
      body.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) }));
      return;
    }
    const again = () => { draw().catch(() => {}); };
    body.replaceChildren(
      totals(current),
      flow(current),
      el('div', { class: 'fin-pair' }, [received(current), used(current, again)]),
      months(current),
      ledger(current, again),
    );
  }

  await draw();
  return [
    bar,
    back,
    el('header', { class: 'admin-head' }, [
      el('div', {}, [dates, el('h1', { class: 'title admin-head__title', text: 'Finance' })]),
      el('div', { class: 'fin-actions' }, [periods, download]),
    ]),
    body,
  ];
}
