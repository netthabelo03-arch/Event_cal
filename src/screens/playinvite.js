// What an artist without a plusespot account sees when they open the invite
// link a Host sent them (033): the event, and "Yes, I'm playing" or "No". They
// can correct how their name is spelled. No account needed.

import { GUEST_ARTIST_LINKS } from '../config.js';
import { guestInvite, answerGuestInvite } from '../music/social.js';
import { formatWhenRange } from '../events/rules.js';
import { brand, el, field, whileBusy, linkTo } from '../dom.js';

const CLOSED = 'This invite link no longer works. The event may have ended or been cancelled, or the Host removed the invite.';

export async function renderPlayInvite({ id }) {
  if (!GUEST_ARTIST_LINKS) {
    return [brand(), el('h1', { class: 'title', text: 'Link closed' }), el('p', { class: 'lead', text: CLOSED })];
  }
  let invite;
  try {
    invite = await guestInvite(id);
  } catch {
    return [brand(), el('h1', { class: 'title', text: 'Link closed' }), el('p', { class: 'lead', text: CLOSED })];
  }
  const name = field({ id: 'artist-name', label: 'Your name as it should show on the event', type: 'text', autocomplete: 'name' });
  name.input.value = invite.name;
  name.input.maxLength = 60;
  const yes = el('button', { type: 'button', class: 'button button--primary', text: "Yes, I'm playing" });
  const no = el('button', { type: 'button', class: 'button button--quiet', text: "No, I'm not playing" });
  const message = el('p', { class: 'field__error', role: 'alert' });
  message.hidden = true;
  const page = el('div', { class: 'stack' });

  const done = (title, lead) => page.replaceChildren(
    el('h1', { class: 'title', text: title }),
    el('p', { class: 'lead', text: lead }),
    el('p', { class: 'link-row' }, ['Want your music on plusespot too? ', linkTo('#/signup', 'Create a free account')]),
  );
  const answer = (button, busy, isYes) => whileBusy(button, busy, async () => {
    message.hidden = true;
    if (isYes && name.input.value.trim().length === 0) {
      name.setError('Enter your name.');
      return;
    }
    try {
      await answerGuestInvite(id, isYes, isYes ? name.input.value.trim() : null);
      if (isYes) done('Thank you, you are on the line-up', `"${name.input.value.trim()}" now shows as playing at ${invite.title}. Changed your mind? Open this link again.`);
      else done('Thanks for letting us know', `You will not be shown as playing at ${invite.title}.`);
    } catch {
      message.textContent = CLOSED;
      message.hidden = false;
    }
  });
  yes.addEventListener('click', () => answer(yes, 'Saving…', true));
  no.addEventListener('click', () => answer(no, 'Saving…', false));

  page.append(
    el('p', { class: 'caption', text: invite.status === 'confirmed' ? 'You confirmed this. You can change it below.' : `${invite.host_name || 'The Host'} invited you to play` }),
    el('h1', { class: 'title', text: invite.title }),
    el('p', { class: 'lead', text: `${formatWhenRange(invite.starts_at, invite.ends_at)} · ${invite.venue}${invite.city ? `, ${invite.city}` : ''}` }),
    name.node,
    el('div', { class: 'stack' }, [yes, no]),
    message,
    el('p', { class: 'event-row__meta', text: 'You do not need a plusespot account. Only your name is shown on the event, and only if you say yes.' }),
  );
  return [brand(), page];
}
