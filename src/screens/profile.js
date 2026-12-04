// Profile and settings: change name or role.
// Logging out is in the menu under the person's name, top right.

import { ROLES, isArtist, isHost, roleToSave } from '../roles.js';
import { updateProfile } from '../auth/api.js';
import { loadViewer, forgetViewer } from '../viewer.js';
import { checkOptionalName } from '../auth/validate.js';
import { friendlyAuthError } from '../auth/errors.js';
import { topBar } from '../usermenu.js';
import { el, field, messageBox, linkTo, whileBusy } from '../dom.js';

export async function renderProfile({ session }) {
  const message = messageBox();

  const back = linkTo('#/', 'Back to Discover');
  back.className = 'text-link';

  const { profile, admin } = await loadViewer(session);

  const heading = el('div', { class: 'stack' }, [
    el('h1', { class: 'title', text: 'Profile' }),
    el('p', { class: 'lead', text: session.user.email ?? '' }),
  ]);

  if (profile === null) {
    if (message.node.hidden) message.show('Your profile was not found. The database setup script may not have been run yet.');
    return [topBar({ profile: null, session, admin }), back, heading, message.node];
  }

  // Kept as its own element so the name on the menu button can be refreshed after saving.
  let bar = topBar({ profile, session, admin });

  // An Artist who also hosts is shown as Artist, with "Artist and Host" chosen below.
  let role = isArtist(profile) ? 'artist' : profile.role;
  let alsoHost = isArtist(profile) && isHost(profile);
  const options = ROLES.map((item) => {
    const button = el('button', { type: 'button', class: 'segmented__option', text: item.name });
    button.addEventListener('click', () => {
      role = item.id;
      updateRole();
    });
    return { item, button };
  });
  // For Artists: post music only, or also promote events as a Host.
  const artistOnly = el('button', { type: 'button', class: 'segmented__option', text: 'Artist only' });
  const artistHost = el('button', { type: 'button', class: 'segmented__option', text: 'Artist and Host' });
  artistOnly.addEventListener('click', () => { alsoHost = false; updateRole(); });
  artistHost.addEventListener('click', () => { alsoHost = true; updateRole(); });
  const artistChoice = el('div', { class: 'field' }, [
    el('span', { class: 'field__label', text: 'As an Artist' }),
    el('div', { class: 'segmented', role: 'group', 'aria-label': 'Artist only, or Artist and Host' }, [artistOnly, artistHost]),
    el('p', { class: 'field__hint', text: 'Artist and Host: post your music and also promote your own events and sell tickets. You get both My music and My events.' }),
  ]);
  function updateRole() {
    for (const { item, button } of options) button.setAttribute('aria-pressed', String(item.id === role));
    artistChoice.hidden = role !== 'artist';
    artistOnly.setAttribute('aria-pressed', String(!alsoHost));
    artistHost.setAttribute('aria-pressed', String(alsoHost));
  }
  updateRole();

  const name = field({ id: 'full-name', label: 'Your name (optional)', autocomplete: 'name', value: profile.full_name });
  const save = el('button', { type: 'submit', class: 'button button--primary', text: 'Save changes' });

  const form = el('form', { class: 'form', novalidate: '' }, [
    name.node,
    el('div', { class: 'field' }, [
      el('span', { class: 'field__label', text: 'I use the app as a' }),
      el('div', { class: 'segmented', role: 'group', 'aria-label': 'Account type' }, options.map(({ button }) => button)),
    ]),
    artistChoice,
    message.node,
    el('div', { class: 'push-down' }, [save]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.clear();
    const nameError = checkOptionalName(name.input.value);
    name.setError(nameError);
    if (nameError) return;

    await whileBusy(save, 'Saving…', async () => {
      try {
        const choice = roleToSave(role, alsoHost);
        const saved = await updateProfile(session.user.id, { fullName: name.input.value, role: choice.role, alsoArtist: choice.also_artist });
        name.input.value = saved.full_name;
        role = isArtist(saved) ? 'artist' : saved.role;
        alsoHost = isArtist(saved) && isHost(saved);
        updateRole();
        forgetViewer();
        const freshBar = topBar({ profile: saved, session, admin });
        bar.replaceWith(freshBar);
        bar = freshBar;
        message.show('Saved.', 'success');
      } catch (error) {
        message.show(friendlyAuthError(error));
      }
    });
  });

  return [bar, back, heading, form];
}
