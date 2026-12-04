// The Alerts box on My reminders (047): the three switches, and who the
// person would hear about. Nothing is sent unless a switch is on.

import { ALERT_KINDS, alertSettings, saveAlertSettings, alertSources, sourceLabel } from './api.js';
import { el } from '../dom.js';

export async function alertsBox(userId) {
  let settings;
  let sources = [];
  try {
    [settings, sources] = await Promise.all([alertSettings(userId), alertSources().catch(() => [])]);
  } catch {
    // The database part (047) is not there yet: no box.
    return null;
  }
  const status = el('p', { class: 'field__error', role: 'alert' });
  status.hidden = true;

  const rows = ALERT_KINDS.map((kind) => {
    const toggle = el('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(settings[kind.id]), 'aria-label': kind.name }, [el('span', { class: 'switch__knob' })]);
    toggle.addEventListener('click', async () => {
      const before = settings;
      const wanted = { ...settings, [kind.id]: !settings[kind.id] };
      toggle.setAttribute('aria-checked', String(wanted[kind.id]));
      status.hidden = true;
      try {
        settings = await saveAlertSettings(userId, wanted);
      } catch {
        settings = before;
        toggle.setAttribute('aria-checked', String(before[kind.id]));
        status.textContent = 'That did not save. Check your connection and try again.';
        status.hidden = false;
      }
    });
    return el('div', { class: 'alerts-box__row' }, [
      el('span', { class: 'alerts-box__text' }, [el('span', { class: 'alerts-box__name', text: kind.name }), el('span', { class: 'alerts-box__note', text: kind.note })]),
      toggle,
    ]);
  });

  return el('section', { class: 'alerts-box', 'aria-labelledby': 'alerts-title' }, [
    el('div', { class: 'alerts-box__head' }, [
      el('h2', { class: 'alerts-box__title', id: 'alerts-title', text: 'Alerts' }),
      el('p', { class: 'alerts-box__note', text: 'Nothing is sent unless a switch is on. New events and Tickets selling are off until you say yes. At most one alert a day.' }),
    ]),
    ...rows,
    status,
    el('div', { class: 'alerts-box__about' }, [
      el('span', { class: 'alerts-box__name', text: 'You get alerts about' }),
      sources.length > 0
        ? el('span', { class: 'alerts-box__chips' }, sources.slice(0, 30).map((source) => el('span', { class: 'alerts-box__chip', text: sourceLabel(source) })))
        : el('span', { class: 'alerts-box__note', text: 'Nobody yet. Follow an artist or a team, or go to an event, and they show here.' }),
      ...(sources.length > 0 ? [el('span', { class: 'alerts-box__note', text: 'Unfollow to stop one of them. Switch off above to stop all.' })] : []),
    ]),
  ]);
}
