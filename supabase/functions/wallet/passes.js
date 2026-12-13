// What goes into a saved ticket in Google Wallet and Apple Wallet (13 Dec 2026).
// Plain JavaScript with no imports, so the tests can run it.
//
// Google Wallet shows the ticket's changing code itself: the same 6 digits as
// My tickets (standard TOTP, 45-second step, the ticket's secret as hex), after
// the ticket's 12-character code, so the door reads it like the app's QR code.
//
// Apple Wallet cannot show a changing code, so the iPhone card has no code to
// scan: it shows the event, date, venue and ticket type, comes up on the lock
// screen near the event, and its back has the link to My tickets, where the
// live code is shown at the door.

/** Seconds per code. The app and the database use the same. */
export const CODE_SECONDS = 45;

const GREEN = '#15803d';
const INK = '#0b1a10';

/** Google's ids allow letters, digits, '.', '_' and '-'. */
export function googleId(issuerId, kind, id) {
  return `${issuerId}.${kind}-${String(id).replace(/[^A-Za-z0-9_-]/g, '')}`;
}

const text = (value) => ({ defaultValue: { language: 'en', value: String(value ?? '') } });

/**
 * The event's class and the ticket's object for Google Wallet.
 * @param {object} t  { ticketId, code, secret, secretTag, ticketType, holder, event: { id, title, starts_at, ends_at, venue, city }, appUrl, logoUrl, issuerId }
 */
export function googleTicket(t) {
  const classId = googleId(t.issuerId, 'event', t.event.id);
  const eventClass = {
    id: classId,
    issuerName: 'plusespot',
    reviewStatus: 'UNDER_REVIEW',
    eventName: text(t.event.title),
    venue: { name: text(t.event.venue), address: text(t.event.city ?? '') },
    dateTime: { start: t.event.starts_at, ...(t.event.ends_at ? { end: t.event.ends_at } : {}) },
    hexBackgroundColor: GREEN,
    ...(t.logoUrl ? { logo: { sourceUri: { uri: t.logoUrl }, contentDescription: text('plusespot') } } : {}),
  };
  const ticket = {
    // A new holder (a ticket sent on) gets a new secret, so a new object.
    id: googleId(t.issuerId, 'ticket', `${t.ticketId}-${t.secretTag}`),
    classId,
    state: 'ACTIVE',
    ticketNumber: t.code,
    ticketType: text(t.ticketType ?? 'Ticket'),
    ...(t.holder ? { ticketHolderName: t.holder } : {}),
    rotatingBarcode: {
      type: 'QR_CODE',
      valuePattern: `${t.code}{totp_value_0}`,
      alternateText: t.code,
      totpDetails: {
        periodMillis: String(CODE_SECONDS * 1000),
        algorithm: 'TOTP_SHA1',
        parameters: [{ key: t.secret, valueLength: 6 }],
      },
    },
    linksModuleData: { uris: [{ uri: myTicketsUrl(t.appUrl, t.event.id), description: 'Open in plusespot', id: 'my-tickets' }] },
  };
  return { eventClass, ticket };
}

/** The claims of the "Save to Google Wallet" token, before signing. */
export function googleSaveClaims({ serviceEmail, origins, eventClass, ticket, now = Date.now() }) {
  return {
    iss: serviceEmail,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(now / 1000),
    origins,
    payload: { eventTicketClasses: [eventClass], eventTicketObjects: [ticket] },
  };
}

/** Where a person goes to save a signed token. */
export const googleSaveUrl = (token) => `https://pay.google.com/gp/v/save/${token}`;

/** My tickets for one event, in the app. */
export function myTicketsUrl(appUrl, eventId) {
  const base = String(appUrl ?? '').replace(/[?#].*$/, '').replace(/\/?$/, '/');
  return `${base}#/tickets/${eventId}`;
}

/**
 * pass.json for Apple Wallet: no barcode, since the code changes every 45
 * seconds and Apple Wallet cannot show that.
 * @param {object} t  { ticketId, code, ticketType, event, appUrl, passTypeId, teamId }
 */
export function applePass(t) {
  const link = myTicketsUrl(t.appUrl, t.event.id);
  return {
    formatVersion: 1,
    passTypeIdentifier: t.passTypeId,
    teamIdentifier: t.teamId,
    serialNumber: t.ticketId,
    organizationName: 'plusespot',
    description: `Ticket: ${t.event.title}`,
    logoText: 'plusespot',
    foregroundColor: 'rgb(255, 255, 255)',
    labelColor: 'rgb(187, 247, 208)',
    backgroundColor: 'rgb(21, 128, 61)',
    relevantDate: t.event.starts_at,
    ...(t.event.ends_at ? { expirationDate: t.event.ends_at } : {}),
    sharingProhibited: true,
    eventTicket: {
      primaryFields: [{ key: 'event', label: 'EVENT', value: t.event.title }],
      secondaryFields: [
        { key: 'date', label: 'WHEN', value: t.event.starts_at, dateStyle: 'PKDateStyleMedium', timeStyle: 'PKDateStyleShort' },
        { key: 'venue', label: 'WHERE', value: [t.event.venue, t.event.city].filter(Boolean).join(', ') },
      ],
      auxiliaryFields: [
        { key: 'type', label: 'TICKET', value: t.ticketType ?? 'Ticket' },
        { key: 'code', label: 'CODE', value: t.code },
      ],
      backFields: [
        { key: 'door', label: 'At the door', value: 'Open My tickets in plusespot and show the QR code there. It changes every 45 seconds, so a picture of it will not work.' },
        { key: 'link', label: 'My tickets', value: link, attributedValue: `<a href="${link}">Open My tickets</a>` },
      ],
    },
  };
}

/** Text of manifest.json: each file's SHA-1, as hex. */
export function appleManifest(hashes) {
  return JSON.stringify(hashes);
}

/** A short-lived link for downloading an Apple pass: "<ticketId>.<expires>". */
export function passLinkBody(ticketId, expires) {
  return `${ticketId}.${expires}`;
}

/** Minutes an Apple pass link works for. */
export const PASS_LINK_MINUTES = 10;

/** The ticket id from a link body, or null when it is malformed or expired. */
export function readPassLink(body, now = Date.now()) {
  const match = /^([0-9a-f-]{36})\.(\d{10,13})$/.exec(String(body ?? ''));
  if (!match || Number(match[2]) < now) return null;
  return match[1];
}
