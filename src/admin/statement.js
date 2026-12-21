// The finance statement an Admin downloads for an accountant: an Excel
// workbook with a Summary (income, expenses, net), Income, Expenses and
// All transactions sheets, plus Notes explaining each term. Built from
// admin_finance's answer (040); the sums are Excel formulas, so the
// accountant can check them.

import { workbook, S, col } from './xlsx.js';
import { itemText } from './finance.js';

const R = (cents) => Math.round(Number(cents) || 0) / 100;

function day(iso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date(iso));
}

function longDate(iso) {
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T00:00:00Z`));
}

/** The Description column: the event sits in its own column, so it is not repeated here. */
function describe(item) {
  if (item.kind === 'cost') return item.what ?? '';
  if (item.kind === 'fee') return '5% commission on a paid order';
  if (item.kind === 'boost') return `Boost, ${item.what ?? ''}`.replace(/, $/, '');
  return 'Paystack card fee on a boost payment';
}

/** The rows of each sheet, as plain data (no file yet). Pure, for tests. */
export function statementSheets(f, today) {
  const items = (f.items ?? []).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const income = items.filter((item) => Number(item.cents) > 0);
  const expenses = items.filter((item) => Number(item.cents) < 0);
  const costsByCategory = Object.entries(f.costs_by_category ?? {}).sort((a, b) => b[1] - a[1]);
  const period = `${longDate(f.from)} to ${longDate(f.to)}`;

  // ---- Summary ----
  const summary = [];
  const put = (...cells) => summary.push(cells);
  const rowOf = () => summary.length; // the row number of the last row put
  put({ v: 'plusespot — Finance statement', s: S.title });
  put({ v: `Period: ${period}`, s: S.bold });
  put({ v: `Prepared ${longDate(today)} from plusespot's records. Amounts in South African rand (ZAR), VAT not separated.`, s: S.note });
  put();
  put({ v: 'INCOME', s: S.heading }, { v: 'Amount', s: S.heading }, { v: 'Note', s: S.heading });
  put('Ticket commission (5% of ticket sales)', { v: R(f.ticket_fee_cents), s: S.money }, `${f.orders} paid orders, ${f.tickets} tickets. Orders refunded in full are left out.`);
  const feeRow = rowOf();
  put('Boost sales (paid promotion of events)', { v: R(f.boost_cents), s: S.money }, `${f.boosts} boosts bought by hosts`);
  const boostRow = rowOf();
  put({ v: 'Total income', s: S.bold }, { v: R(f.received_cents), s: S.total, f: `SUM(B${feeRow}:B${boostRow})` });
  const incomeTotalRow = rowOf();
  put();
  put({ v: 'EXPENSES', s: S.heading }, { v: 'Amount', s: S.heading }, { v: 'Note', s: S.heading });
  const firstExpenseRow = rowOf() + 1;
  for (const [category, cents] of costsByCategory) put(`Running costs — ${category}`, { v: R(cents), s: S.money }, 'Entered by the Admin (see Expenses sheet)');
  if (costsByCategory.length === 0) put('Running costs', { v: 0, s: S.money }, 'None entered for this period');
  put('Card processing fees on boosts (Paystack)', { v: R(f.boost_card_fee_cents), s: S.money }, 'Estimated at 2.9% + R1.00 + VAT per boost payment; confirm against the Paystack statement');
  const lastExpenseRow = rowOf();
  put({ v: 'Total expenses', s: S.bold }, { v: R(f.used_cents), s: S.total, f: `SUM(B${firstExpenseRow}:B${lastExpenseRow})` });
  const expenseTotalRow = rowOf();
  put();
  put({ v: 'NET (income less expenses)', s: S.bold }, { v: R(Number(f.received_cents) - Number(f.used_cents)), s: S.total, f: `B${incomeTotalRow}-B${expenseTotalRow}` });
  put();
  put({ v: 'TICKET MONEY HANDLED (not plusespot income)', s: S.heading }, { v: 'Amount', s: S.heading }, { v: 'Note', s: S.heading });
  put('Paid by ticket buyers', { v: R(f.buyers_paid_cents), s: S.money }, 'Collected by Paystack at checkout and split at once; plusespot never holds it');
  put('  of which card processing fees (Paystack)', { v: R(f.card_fee_cents), s: S.money }, 'Paid by the buyer on top of the ticket price');
  put("  of which hosts' share", { v: R(f.hosts_share_cents), s: S.money }, `Paid after each event by Paystack Transfer to ${f.hosts} host${Number(f.hosts) === 1 ? '' : 's'}' bank accounts (split at checkout before 21 Dec 2026)`);
  put('  of which plusespot commission (5%)', { v: R(f.ticket_fee_cents), s: S.money }, 'The same amount as under Income');
  put('Refunded to buyers', { v: R(f.refunded_cents), s: S.money }, `${f.refunds} refunded order${Number(f.refunds) === 1 ? '' : 's'}; a refunded order earns plusespot nothing`);

  // ---- Income / Expenses / All ----
  const head = (...names) => names.map((name) => ({ v: name, s: S.heading }));
  const list = (rows, signed) => {
    const out = [head('Date', 'Type', 'Description', 'Event', 'Amount')];
    for (const item of rows) {
      out.push([{ d: day(item.at) }, itemText(item).type, describe(item), item.event_title ?? '', { v: signed ? R(item.cents) : Math.abs(R(item.cents)), s: S.money }]);
    }
    const last = out.length;
    out.push([{ v: 'Total', s: S.bold }, null, null, null, { v: rows.reduce((sum, item) => sum + (signed ? R(item.cents) : Math.abs(R(item.cents))), 0), s: S.total, f: last > 1 ? `SUM(E2:E${last})` : undefined }]);
    return out;
  };

  const all = [head('Date', 'Type', 'Description', 'Event', 'In', 'Out', 'Balance')];
  let balance = 0;
  items.forEach((item, i) => {
    const rands = R(item.cents);
    balance += rands;
    const r = i + 2;
    all.push([{ d: day(item.at) }, itemText(item).type, describe(item), item.event_title ?? '',
      rands > 0 ? { v: rands, s: S.money } : null, rands < 0 ? { v: -rands, s: S.money } : null,
      { v: Math.round(balance * 100) / 100, s: S.money, f: i === 0 ? `E${r}-F${r}` : `G${r - 1}+E${r}-F${r}` }]);
  });
  const lastAll = all.length;
  all.push([{ v: 'Total', s: S.bold }, null, null, null,
    { v: R(f.received_cents), s: S.total, f: lastAll > 1 ? `SUM(E2:E${lastAll})` : undefined },
    { v: R(f.used_cents), s: S.total, f: lastAll > 1 ? `SUM(F2:F${lastAll})` : undefined },
    { v: Math.round(balance * 100) / 100, s: S.total, f: lastAll > 1 ? `E${lastAll + 1}-F${lastAll + 1}` : undefined }]);

  const notes = [
    [{ v: 'What each term means', s: S.title }],
    [],
    [{ v: 'Ticket commission', s: S.bold }, { v: 'plusespot keeps 5% of the ticket price on every paid order. Paystack deducts it at checkout and pays the rest to the host. An order refunded in full earns no commission and is left out.', s: S.note }],
    [{ v: 'Boost sales', s: S.bold }, { v: 'A host pays plusespot to promote an event for 1, 3 or 7 days. This is plusespot income in full.', s: S.note }],
    [{ v: 'Running costs', s: S.bold }, { v: 'Bills the Admin entered in plusespot (hosting, email, domain, marketing, legal, other). Ask the Admin for the invoices.', s: S.note }],
    [{ v: 'Card processing fees on boosts', s: S.bold }, { v: "Paystack's fee on each boost payment. plusespot estimates it as 2.9% + R1.00 + 15% VAT; the exact amount is on the Paystack statement.", s: S.note }],
    [{ v: 'Ticket money handled', s: S.bold }, { v: "Shown for completeness only. Buyers pay Paystack; Paystack pays the host's share into the host's bank account and plusespot's 5% into plusespot's. plusespot never holds the hosts' money, so it is not income or a liability.", s: S.note }],
    [{ v: 'Dates and currency', s: S.bold }, { v: 'All dates are South African time (SAST). All amounts are South African rand, including VAT where charged; VAT is not separated in this statement.', s: S.note }],
    [{ v: 'Formulas', s: S.bold }, { v: 'Totals, the net figure and the running balance are Excel formulas, so they can be checked and the sheets can be sorted or filtered.', s: S.note }],
  ];

  return [
    { name: 'Summary', rows: summary, widths: [46, 16, 90] },
    { name: 'Income', rows: list(income, false), widths: [12, 16, 40, 36, 14], freeze: 1 },
    { name: 'Expenses', rows: list(expenses, false), widths: [12, 16, 40, 36, 14], freeze: 1 },
    { name: 'All transactions', rows: all, widths: [12, 16, 40, 36, 14, 14, 14], freeze: 1 },
    { name: 'Notes', rows: notes, widths: [30, 110] },
  ];
}

/** The .xlsx bytes of the statement. */
export function statementWorkbook(f, today) {
  return workbook(statementSheets(f, today));
}

export { col };
