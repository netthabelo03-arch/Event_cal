// Stalls for sellers at an event (050): the rules, with no screen or network
// in them, so they can be tested on their own.
//
// A Host says "Sellers wanted" and sets a price; a person registered as a
// seller applies; the Host answers; an approved seller has PAY_HOURS to pay.

/** Hours an approved seller has to pay. The database decides (stall_pay_hours); keep the two the same. */
export const PAY_HOURS = 48;

export const SELLER_NAME_MAX = 60;
export const GOODS_MAX = 200;
export const MOST_PEOPLE_PER_STALL = 20;

/** A phone number with spaces, dashes and brackets taken out. */
export function cleanSellerPhone(text) {
  return String(text ?? '').replace(/[\s()-]/g, '');
}

/**
 * Check a seller's three details.
 * @returns {{ name: string | null, goods: string | null, phone: string | null } | null} null when all are fine
 */
export function checkSeller({ name, goods, phone }) {
  const errors = { name: null, goods: null, phone: null };
  const cleanName = String(name ?? '').trim();
  const cleanGoods = String(goods ?? '').trim();
  if (cleanName.length < 2) errors.name = 'Enter your business or stall name.';
  else if (cleanName.length > SELLER_NAME_MAX) errors.name = `Keep the name to ${SELLER_NAME_MAX} characters.`;
  if (cleanGoods.length < 2) errors.goods = 'Say what you sell, for example: braai plates and cold drinks.';
  else if (cleanGoods.length > GOODS_MAX) errors.goods = `Keep this to ${GOODS_MAX} characters.`;
  if (!/^\+?[0-9]{9,15}$/.test(cleanSellerPhone(phone))) errors.phone = 'Enter a phone number, like 082 555 0143.';
  return errors.name || errors.goods || errors.phone ? errors : null;
}

/**
 * Check what a Host typed for an event's stalls.
 * @returns {{ ok: boolean, values?: { priceCents: number, quantity: number, admits: number, wanted: string }, errors: { price: string | null, quantity: string | null, admits: string | null, wanted: string | null } }}
 */
export function checkStallSetup({ price, quantity, admits, wanted }) {
  const errors = { price: null, quantity: null, admits: null, wanted: null };
  const priceText = String(price ?? '').replace(/[R\s]/gi, '').replace(',', '.');
  const rand = priceText === '' ? NaN : Number(priceText);
  if (!Number.isFinite(rand) || rand < 0 || rand > 100000) errors.price = 'Enter the price of one stall in rand. Use 0 for a free stall.';
  const count = Number(String(quantity ?? '').trim());
  if (!Number.isInteger(count) || count < 1 || count > 100000) errors.quantity = 'Enter how many stalls there are, 1 or more.';
  const people = Number(String(admits ?? '').trim());
  if (!Number.isInteger(people) || people < 1 || people > MOST_PEOPLE_PER_STALL) errors.admits = `Enter how many people one stall lets in, 1 to ${MOST_PEOPLE_PER_STALL}.`;
  const note = String(wanted ?? '').trim();
  if (note.length > GOODS_MAX) errors.wanted = `Keep this to ${GOODS_MAX} characters.`;
  const ok = !errors.price && !errors.quantity && !errors.admits && !errors.wanted;
  return ok ? { ok, errors, values: { priceCents: Math.round(rand * 100), quantity: count, admits: people, wanted: note } } : { ok, errors };
}

/** Stalls still free: those offered less those paid for or approved and inside their time to pay. */
export function stallsLeft(offer) {
  return Math.max(0, (offer?.quantity ?? 0) - (offer?.taken ?? 0));
}

/** "1 stall", "3 stalls". */
export function stallWords(count) {
  return `${count} ${count === 1 ? 'stall' : 'stalls'}`;
}

/** "lets in 1 person", "lets in 2 people". */
export function admitsWords(admits) {
  return `lets in ${admits} ${admits === 1 ? 'person' : 'people'}`;
}

/**
 * Where an application stands now.
 * An approved one whose time to pay has passed is "expired"; a paid one whose
 * order was refunded is "refunded".
 * @returns {'waiting' | 'approved' | 'expired' | 'paid' | 'refunded' | 'declined' | 'withdrawn'}
 */
export function applicationState(application, now = Date.now()) {
  if (application.status === 'approved' && (!application.pay_by || Date.parse(application.pay_by) <= now)) return 'expired';
  if (application.status === 'paid' && application.orders?.refund_status) return 'refunded';
  return application.status;
}

/** The short word on an application, as the seller reads it. */
export const STATE_LABEL = {
  waiting: 'Waiting',
  approved: 'Approved',
  expired: 'Time ran out',
  paid: 'Paid',
  refunded: 'Refunded',
  declined: 'Not this time',
  withdrawn: 'Taken back',
};

/** What an application costs: stalls times the price that stood when the seller applied. */
export function applicationCents(application) {
  return application.quantity * application.unit_price_cents;
}

/** "Tue 8 Dec, 14:00" in South African time. */
export function payByWords(iso) {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' }).format(date);
  const time = new Intl.DateTimeFormat('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Johannesburg' }).format(date);
  // "Tue 08 Dec" reads better as "Tue 8 Dec".
  return `${day.replace(',', '').replace(/\b0(\d)\b/, '$1')}, ${time}`;
}

/**
 * The three numbers at the top of a Host's Sellers list.
 * @returns {{ taken: number, toAnswer: number, paidCents: number }}
 */
export function hostTotals(applications, now = Date.now()) {
  let taken = 0;
  let toAnswer = 0;
  let paidCents = 0;
  for (const application of applications) {
    const state = applicationState(application, now);
    if (state === 'waiting') toAnswer += 1;
    if (state === 'approved' || state === 'paid') taken += application.quantity;
    if (state === 'paid') paidCents += applicationCents(application);
  }
  return { taken, toAnswer, paidCents };
}

const MESSAGES = {
  not_signed_in: 'Log in first.',
  not_a_seller: 'Switch on "I also sell at events" in your Profile first.',
  bad_seller_name: 'Enter your business or stall name.',
  bad_seller_goods: 'Say what you sell.',
  bad_seller_phone: 'Enter a phone number, like 082 555 0143.',
  own_event: 'This is your own event, so you cannot take a stall at it.',
  event_not_on_sale: 'This event is no longer taking sellers.',
  event_over: 'This event is over.',
  no_stalls: 'This event is not taking sellers.',
  stalls_full: 'There are not that many stalls left.',
  bad_quantity: 'Choose how many stalls.',
  not_your_event: 'Only the Host of this event can do that.',
  not_your_application: 'This application can no longer be taken back.',
  already_answered: 'This application was already answered.',
  stalls_already_taken: 'More stalls than that are already taken. Enter a higher number.',
  stall_not_approved: 'The time to pay for this stall has passed, or the Host has not approved it.',
  bad_stall_price: 'Enter the price of one stall in rand.',
  bad_stall_quantity: 'Enter how many stalls there are.',
  bad_stall_admits: 'Enter how many people one stall lets in.',
  bad_stall_wanted: 'Keep the note shorter.',
};

/** A plain sentence for a refusal from the database. */
export function stallErrorMessage(code) {
  return MESSAGES[code] ?? 'That did not work. Check your connection and try again.';
}
