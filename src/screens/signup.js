// Sign-up screen: create an account with just an email and a password. Everyone starts as a Goer; becoming a Host or Artist, and
// adding a name, happen later in the profile.

import { signInReason } from '../gate.js';
import { signUp } from '../auth/api.js';
import { checkSignUp, passwordRules } from '../auth/validate.js';
import { friendlyAuthError } from '../auth/errors.js';
import { el, brand, field, messageBox, linkTo, whileBusy, passwordChecklist } from '../dom.js';
import { CELL_NUMBERS } from '../config.js';
import { checkCell, cleanCell, cellTaken, cellErrorMessage } from '../account/cell.js';

export function renderSignUp() {
  const email = field({ id: 'email', label: 'Email address', type: 'email', autocomplete: 'email' });
  const password = field({ id: 'password', label: 'Password', type: 'password', autocomplete: 'new-password' });
  // Cell number (043), only once it is switched on: one per account, seen only by its owner.
  const cell = CELL_NUMBERS ? field({ id: 'cell', label: 'Cell number', type: 'tel', autocomplete: 'tel-national' }) : null;
  if (cell) cell.input.placeholder = '082 555 0148';
  if (cell) cell.node.append(el('p', { class: 'field__hint', text: 'Only you see this. One number per account. We use it to help you get back in if you lose access.' }));
  const message = messageBox();
  const submit = el('button', { type: 'submit', class: 'button button--primary', text: 'Sign up' });

  const form = el('form', { class: 'form', novalidate: '' }, [
    email.node,
    ...(cell ? [cell.node] : []),
    password.node,
    passwordChecklist(password.input, passwordRules),
    message.node,
    el('div', { class: 'push-down stack' }, [
      submit,
      el('p', { class: 'link-row' }, ['By continuing you agree to the ', linkTo('#/terms', 'Terms'), ' and ', linkTo('#/privacy', 'Privacy Policy'), '.']),
      el('p', { class: 'link-row' }, ['Already have an account? ', linkTo('#/signin', 'Log in')]),
    ]),
  ]);

  // Sent here to keep listening or to buy tickets? Say so.
  const reason = signInReason();
  const intro = el('div', { class: 'stack' }, [
    el('h1', { class: 'title', text: 'Create your account' }),
    el('p', { class: 'lead', text: reason ? `${reason.lead.replace(/^Log in or create a free account/, 'Create a free account')}` : 'It is free and takes a few seconds.' }),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.clear();
    const values = { email: email.input.value, password: password.input.value };
    const { ok, errors } = checkSignUp(values);
    email.setError(errors.email ?? null);
    password.setError(errors.password ?? null);
    const cellError = cell ? checkCell(cell.input.value) : null;
    cell?.setError(cellError);
    if (!ok || cellError) return;
    if (cell) values.cell = cleanCell(cell.input.value);

    await whileBusy(submit, 'Creating your account…', async () => {
      try {
        // One number, one account: say so before the account is made.
        if (values.cell && await cellTaken(values.cell)) {
          cell.setError(cellErrorMessage({ message: 'cell_taken' }));
          return;
        }
        const { needsEmailConfirmation } = await signUp(values);
        if (needsEmailConfirmation) {
          // Only happens while "Confirm email" is switched on in Supabase.
          intro.replaceWith(
            el('div', { class: 'stack' }, [
              el('h1', { class: 'title', text: 'One last step' }),
              el('p', { class: 'lead', text: `We sent a link to ${values.email.trim()}. Open it in this browser and you are in. You only need to do this once.` }),
            ]),
          );
          form.replaceWith(el('p', { class: 'link-row' }, ['Opened it already? ', linkTo('#/signin', 'Log in')]));
        }
        // Otherwise the person is signed in at once and the app moves on by itself.
      } catch (error) {
        message.show(friendlyAuthError(error));
      }
    });
  });

  return [brand(), intro, form];
}
