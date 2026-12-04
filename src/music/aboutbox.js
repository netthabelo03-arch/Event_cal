// The "About you" box on My music (048). With no About yet, it offers a draft
// made from the artist's own plusespot record and asks before using it: Use
// this, Edit, or No thanks. With one, it shows it with Edit and Remove.

import { ABOUT_MAX, checkArtistAbout, draftAbout, artistAbout, saveMyAbout } from './about.js';
import { el, whileBusy } from '../dom.js';

const DECLINED = 'plusespot.about-draft-declined';

/** @param {string} userId @param {object} facts see draftAbout() */
export async function aboutBox(userId, facts) {
  let about;
  try {
    about = await artistAbout(userId);
  } catch {
    // The database part (048) is not there yet: no box.
    return null;
  }
  const body = el('div', { class: 'about-box__body' });
  const node = el('section', { class: 'about-box', 'aria-labelledby': 'about-box-title' }, [
    el('div', { class: 'about-box__head' }, [
      el('h2', { class: 'admin-card__title', id: 'about-box-title', text: 'About you' }),
      el('span', { class: 'event-row__meta', text: 'Shown on your public page and while your songs play' }),
    ]),
    body,
  ]);
  const declined = () => { try { return localStorage.getItem(DECLINED) === userId; } catch { return false; } };
  const button = (text, kind = 'quiet') => el('button', { type: 'button', class: `button button--${kind} button--small`, text });

  function showSaved() {
    const edit = button('Edit');
    const remove = button('Remove');
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    edit.addEventListener('click', () => showEditor(about));
    remove.addEventListener('click', () => whileBusy(remove, 'Removing…', async () => {
      try {
        about = await saveMyAbout('');
        show();
      } catch {
        problem.textContent = 'That did not work. Check your connection and try again.';
        problem.hidden = false;
      }
    }));
    body.replaceChildren(el('p', { class: 'about-box__text', text: about }), problem, el('div', { class: 'about-box__buttons' }, [edit, remove]));
  }

  // Nothing is published from here until the artist presses a button.
  function showOffer() {
    const draft = draftAbout(facts);
    const use = button('Use this', 'primary');
    const edit = button('Edit first');
    const no = button('No thanks');
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    use.addEventListener('click', () => whileBusy(use, 'Saving…', async () => {
      try {
        about = await saveMyAbout(draft);
        show();
      } catch {
        problem.textContent = 'That did not save. Check your connection and try again.';
        problem.hidden = false;
      }
    }));
    edit.addEventListener('click', () => showEditor(draft));
    no.addEventListener('click', () => {
      try { localStorage.setItem(DECLINED, userId); } catch { /* asked again next time */ }
      show();
    });
    body.replaceChildren(
      el('p', { class: 'about-box__ask', text: 'We wrote a short About from your own songs and numbers on plusespot. May we put it on your page? Nothing shows until you say yes.' }),
      el('blockquote', { class: 'about-box__draft', text: draft }),
      problem,
      el('div', { class: 'about-box__buttons' }, [use, edit, no]),
    );
  }

  function showEmpty() {
    const write = button('Write your About');
    const draft = button('Show me a draft');
    write.addEventListener('click', () => showEditor(''));
    draft.addEventListener('click', showOffer);
    body.replaceChildren(el('p', { class: 'event-row__meta', text: 'You have no About yet.' }), el('div', { class: 'about-box__buttons' }, [write, draft]));
  }

  function showEditor(start) {
    const area = el('textarea', { class: 'input about-box__area', rows: '5', maxlength: String(ABOUT_MAX), 'aria-label': 'About you' });
    area.value = start;
    const counter = el('span', { class: 'event-row__meta' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    const count = () => { counter.textContent = `${area.value.trim().length} of ${ABOUT_MAX}`; };
    area.addEventListener('input', count);
    count();
    const save = button('Save', 'primary');
    const cancel = button('Cancel');
    cancel.addEventListener('click', show);
    save.addEventListener('click', () => {
      const wrong = checkArtistAbout(area.value);
      problem.textContent = wrong ?? '';
      problem.hidden = !wrong;
      if (wrong) return;
      whileBusy(save, 'Saving…', async () => {
        try {
          about = await saveMyAbout(area.value);
          show();
        } catch {
          problem.textContent = 'That did not save. Check your connection and try again.';
          problem.hidden = false;
        }
      });
    });
    body.replaceChildren(
      area,
      el('p', { class: 'event-row__meta', text: 'Your story, your sound, what you have released. Keep it true and yours: no links, and nothing copied from other sites.' }),
      counter, problem,
      el('div', { class: 'about-box__buttons' }, [save, cancel]),
    );
    area.focus();
  }

  function show() {
    if (about) showSaved();
    else if (declined()) showEmpty();
    else showOffer();
  }
  show();
  return node;
}
