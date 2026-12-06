// Profile and settings: change name or role.
// Logging out is in the menu under the person's name, top right.

import { ROLES, isArtist, isHost, roleToSave } from '../roles.js';
import { updateProfile } from '../auth/api.js';
import { loadViewer, forgetViewer } from '../viewer.js';
import { checkOptionalName } from '../auth/validate.js';
import { friendlyAuthError } from '../auth/errors.js';
import { topBar } from '../usermenu.js';
import { el, field, messageBox, linkTo, whileBusy } from '../dom.js';
import { CELL_NUMBERS } from '../config.js';
import { NOW } from '../switches.js';
import { sellerSection } from '../stalls/sellerbox.js';
import { installSection } from '../install.js';
import { myCell, setMyCell, changeMyCell, sendCellCode, confirmCellCode, checkCell, cleanCell, cleanCode, maskCell, maskEmail, cellErrorMessage, CODE_LENGTH, CODE_MINUTES } from '../account/cell.js';

/**
 * The cell number on Profile (043, when switched on). Without a number: a
 * field to add one. With one: the number masked, and Change, which emails a
 * 6-digit code to the account's address; only once the code is confirmed can
 * the new number be typed (the database refuses otherwise).
 */
async function cellSection(session) {
  const email = session.user.email ?? '';
  const node = el('section', { class: 'cell-box', 'aria-label': 'Cell number' });
  let cell = null;
  try {
    cell = await myCell(session.user.id);
  } catch {
    // The database part (043) has not been run, or the connection dropped: say nothing here.
    return null;
  }
  const status = el('p', { class: 'field__error', role: 'alert' });
  status.hidden = true;
  const say = (text) => { status.textContent = text ?? ''; status.hidden = !text; };

  function numberForm(label, hint, buttonText, save) {
    const input = field({ id: 'cell', label, type: 'tel', autocomplete: 'tel-national' });
    input.input.placeholder = '082 555 0148';
    const button = el('button', { type: 'submit', class: 'button button--primary', text: buttonText });
    const form = el('form', { class: 'form cell-box__form', novalidate: '' }, [input.node, el('p', { class: 'field__hint', text: hint }), button]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      say(null);
      const problem = checkCell(input.input.value);
      input.setError(problem);
      if (problem) return;
      await whileBusy(button, 'Saving…', async () => {
        try {
          cell = await save(cleanCell(input.input.value));
          showNumber('Saved.');
        } catch (error) {
          say(cellErrorMessage(error));
        }
      });
    });
    return form;
  }

  function showNumber(note = '') {
    say(null);
    if (!cell) {
      node.replaceChildren(
        numberForm('Cell number', 'Only you see this. One number per account. We use it to help you get back in if you lose access.', 'Save number', setMyCell),
        status,
      );
      return;
    }
    const change = el('button', { type: 'button', class: 'text-link cell-box__change', text: 'Change' });
    change.addEventListener('click', askForCode);
    node.replaceChildren(
      el('span', { class: 'field__label', text: 'Cell number' }),
      el('div', { class: 'cell-box__row' }, [
        el('span', { class: 'cell-box__text' }, [el('span', { class: 'cell-box__number', text: maskCell(cell) }), el('span', { class: 'cell-box__note', text: 'Hidden from everyone else' })]),
        change,
      ]),
      ...(note ? [el('p', { class: 'message message--success', role: 'status', text: note })] : []),
      status,
    );
  }

  // Step 1: a code goes to the account's email; the person types it here.
  async function askForCode() {
    say(null);
    const code = el('input', { id: 'cell-code', class: 'input cell-box__code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: String(CODE_LENGTH), 'aria-label': `${CODE_LENGTH}-digit code` });
    code.addEventListener('input', () => { code.value = cleanCode(code.value); });
    const confirm = el('button', { type: 'submit', class: 'button button--primary', text: 'Confirm code' });
    const again = el('button', { type: 'button', class: 'text-link', text: 'Send a new code' });
    const cancel = el('button', { type: 'button', class: 'button button--quiet', text: 'Cancel' });
    const sent = el('p', { class: 'cell-box__words', text: `Sending a code to ${maskEmail(email)}…` });
    const send = async () => {
      say(null);
      try {
        await sendCellCode(email);
        sent.textContent = `We emailed a ${CODE_LENGTH}-digit code to ${maskEmail(email)}. Enter it to prove it is you. The code works for ${CODE_MINUTES} minutes.`;
      } catch (error) {
        sent.textContent = 'The code could not be sent.';
        say(cellErrorMessage(error));
      }
    };
    again.addEventListener('click', send);
    cancel.addEventListener('click', () => showNumber());
    const form = el('form', { class: 'form cell-box__form', novalidate: '' }, [
      el('h2', { class: 'cell-box__title', text: 'Change your cell number' }),
      sent, code, again, confirm, cancel,
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      say(null);
      if (cleanCode(code.value).length !== CODE_LENGTH) {
        say(`Enter the ${CODE_LENGTH} digits from the email.`);
        return;
      }
      await whileBusy(confirm, 'Checking…', async () => {
        try {
          await confirmCellCode(email, code.value);
          askForNumber();
        } catch (error) {
          say(cellErrorMessage(error));
        }
      });
    });
    node.replaceChildren(form, status);
    code.focus();
    await send();
  }

  // Step 2: the code was right; now the new number.
  function askForNumber() {
    say(null);
    const cancel = el('button', { type: 'button', class: 'button button--quiet', text: 'Cancel' });
    cancel.addEventListener('click', () => showNumber());
    const form = numberForm('Your new cell number', `Code confirmed. Save the new number within ${CODE_MINUTES} minutes.`, 'Save new number', changeMyCell);
    form.prepend(el('h2', { class: 'cell-box__title', text: 'Change your cell number' }));
    form.append(cancel);
    node.replaceChildren(form, status);
    form.querySelector('input')?.focus();
  }

  showNumber();
  return node;
}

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
  // While Music is switched off, Artist is offered only to someone who already is one.
  const options = ROLES.filter((item) => item.id !== 'artist' || NOW.music || isArtist(profile)).map((item) => {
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

  // Cell number (043), only once it is switched on.
  const cellBox = CELL_NUMBERS ? await cellSection(session) : null;

  // Selling at events (050): any account can also be a seller.
  let shown = profile;
  const sellerBox = await sellerSection(session, (isSeller) => {
    shown = { ...shown, also_seller: isSeller };
    forgetViewer();
    const freshBar = topBar({ profile: shown, session, admin });
    bar.replaceWith(freshBar);
    bar = freshBar;
  });

  // Install the app, where this device can and has not yet.
  const installBox = installSection();

  return [bar, back, heading, form, ...(cellBox ? [cellBox] : []), ...(sellerBox ? [sellerBox] : []), ...(installBox ? [installBox] : [])];
}
