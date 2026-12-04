// Cell numbers on accounts (043): built, switched on with CELL_NUMBERS in
// config.js. One number per account, seen only by its owner, changed only
// after confirming a 6-digit code sent to the account's email address.

import { getClient } from '../auth/client.js';

/** Codes are 6 digits and work for 10 minutes (the database checks the time). */
export const CODE_LENGTH = 6;
export const CODE_MINUTES = 10;

/**
 * A South African cell number as the database keeps it, "+27825550148", or
 * null when it is not one. Accepts "082 555 0148", "82 555 0148",
 * "+27 82 555 0148", "0027 82…" and "27 82…".
 */
export function cleanCell(input) {
  let digits = String(input ?? '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  digits = digits.replace(/\+/g, '');
  if (digits.startsWith('27') && digits.length === 11) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 10) digits = digits.slice(1);
  // Cell numbers start with 6, 7 or 8 and have 9 digits after the country code.
  return /^[6-8]\d{8}$/.test(digits) ? `+27${digits}` : null;
}

/** null when the number is fine, or what to tell the person. */
export function checkCell(input) {
  if (!String(input ?? '').trim()) return 'Enter your cell number.';
  return cleanCell(input) ? null : 'Enter a South African cell number, like 082 555 0148.';
}

/** "+27 •• ••• 0148": enough for its owner to recognise, no more. */
export function maskCell(cell) {
  const text = String(cell ?? '');
  return text.length >= 8 ? `${text.slice(0, 3)} •• ••• ${text.slice(-4)}` : '';
}

/** "t•••••o@example.com" */
export function maskEmail(email) {
  const [name, domain] = String(email ?? '').split('@');
  if (!name || !domain) return '';
  const hidden = name.length <= 2 ? `${name[0]}•` : `${name[0]}${'•'.repeat(Math.min(6, name.length - 2))}${name[name.length - 1]}`;
  return `${hidden}@${domain}`;
}

/** Only the digits of a typed code, at most six. */
export function cleanCode(input) {
  return String(input ?? '').replace(/\D/g, '').slice(0, CODE_LENGTH);
}

/** What to say for each way saving a number can fail. */
export function cellErrorMessage(error) {
  const text = `${error?.message ?? ''} ${error?.code ?? ''}`;
  if (/cell_taken|23505/.test(text)) return 'This number is already used on another account. Log in to that account, or use a different number.';
  if (/code_needed/.test(text)) return 'Confirm the code we emailed you first. Codes work for 10 minutes.';
  if (/cell_invalid/.test(text)) return 'Enter a South African cell number, like 082 555 0148.';
  if (/cell_already_set/.test(text)) return 'Your account already has a number. Use Change to replace it.';
  if (/otp_expired|expired|invalid/i.test(text)) return 'That code is not right, or it has expired. Check the newest email, or send a new code.';
  if (/rate|too many|429/i.test(text)) return 'Too many tries. Wait a minute, then try again.';
  return 'That did not work. Check your connection and try again.';
}

// ---------- the database and the accounts service ----------

/** This account's number, or null. Only its owner can read it. */
export async function myCell(userId) {
  const client = await getClient();
  const { data, error } = await client.from('profiles').select('cell').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.cell ?? null;
}

/** Whether a number is already on another account. */
export async function cellTaken(cell) {
  const client = await getClient();
  const { data, error } = await client.rpc('cell_taken', { p_cell: cell });
  if (error) throw error;
  return data === true;
}

/** Add a number to an account that has none. */
export async function setMyCell(cell) {
  const client = await getClient();
  const { data, error } = await client.rpc('set_my_cell', { p_cell: cell });
  if (error) throw error;
  return data;
}

/** Replace the number. Refused unless a code was confirmed in the last 10 minutes. */
export async function changeMyCell(cell) {
  const client = await getClient();
  const { data, error } = await client.rpc('change_my_cell', { p_cell: cell });
  if (error) throw error;
  return data;
}

/** Email a 6-digit code to the account's own address. Never creates an account. */
export async function sendCellCode(email) {
  const client = await getClient();
  const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error) throw error;
}

/** Confirm the emailed code. The person stays signed in; their token now says they just proved it. */
export async function confirmCellCode(email, code) {
  const client = await getClient();
  const { error } = await client.auth.verifyOtp({ email, token: cleanCode(code), type: 'email' });
  if (error) throw error;
}
