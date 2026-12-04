// Asking permission before any alert is sent (047). Shown once, the first time
// a person follows an artist or a team: "Shall we tell you…?". Yes switches
// "New events" and "Tickets selling" on; No leaves them off. Either answer is
// remembered, and the switches in My reminders change it at any time.

import { alertSettings, saveAlertSettings } from './api.js';
import { el, icon } from '../dom.js';

const BELL = '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9z"></path><path d="M10 20.500a2 2 0 0 0 4 0"></path>';

/**
 * Ask, unless this person was asked before. Resolves when the sheet is
 * answered or closed (or at once when there is nothing to ask).
 * @param {string} userId
 * @param {string} name  who was just followed, e.g. "Tich" or "Orlando Pirates"
 */
export async function askAboutAlerts(userId, name) {
  let settings;
  try {
    settings = await alertSettings(userId);
  } catch {
    // The database part (047) is not there, or the connection dropped: do not ask.
    return;
  }
  if (settings.asked) return;

  await new Promise((resolve) => {
    const yes = el('button', { type: 'button', class: 'button button--primary', text: 'Yes, tell me' });
    const no = el('button', { type: 'button', class: 'button button--quiet', text: 'No thanks' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const sheet = el('div', { class: 'alert-ask__sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'alert-ask-title' }, [
      el('span', { class: 'alert-ask__icon', 'aria-hidden': 'true' }, [icon(BELL, 22)]),
      el('h2', { class: 'alert-ask__title', id: 'alert-ask-title', text: name ? `You now follow ${name}` : 'Alerts' }),
      el('p', { class: 'alert-ask__text', text: `Shall we tell you when ${name || 'someone you follow'} has a new event on plusespot, and when its tickets are selling fast?` }),
      el('p', { class: 'alert-ask__small', text: 'By email, and on this phone if you allow notifications. At most one message a day. You can switch it off at any time in My reminders.' }),
      problem,
      yes,
      no,
    ]);
    const veil = el('div', { class: 'alert-ask' }, [sheet]);
    const close = () => { veil.remove(); resolve(); };
    const answer = async (on) => {
      yes.disabled = true;
      no.disabled = true;
      try {
        await saveAlertSettings(userId, { newEvents: on, ticketSales: on, reminders: settings.reminders });
        close();
      } catch {
        yes.disabled = false;
        no.disabled = false;
        problem.textContent = 'That did not save. Check your connection and try again.';
        problem.hidden = false;
      }
    };
    yes.addEventListener('click', () => answer(true));
    no.addEventListener('click', () => answer(false));
    // Closing without answering sends nothing and asks again another time.
    veil.addEventListener('click', (event) => { if (event.target === veil) close(); });
    veil.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    document.body.append(veil);
    yes.focus();
  });
}
