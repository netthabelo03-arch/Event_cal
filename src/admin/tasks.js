// The Admin to-do list (034): everything still to do before launch, and the
// features built but switched off. Marking an item done turns it green and
// moves it to Completed; Undo puts it back. Only Admins can see or change it.

import { getClient } from '../auth/client.js';
import { friendlyAuthError } from '../auth/errors.js';
import { el, whileBusy } from '../dom.js';

const COLUMNS = 'id, ref, section, title, why, owner, steps, sort, done_at';
export const SECTIONS = ['Money', 'Reminders', 'Legal', 'Testing', 'Accounts and safety', 'Planned features', 'Should do'];

export async function listTasks() {
  const client = await getClient();
  const { data, error } = await client.from('admin_tasks').select(COLUMNS).order('sort');
  if (error) throw error;
  return data;
}

export async function setTaskDone(taskId, userId, done) {
  const client = await getClient();
  const change = done ? { done_at: new Date().toISOString(), done_by: userId } : { done_at: null, done_by: null };
  const { error } = await client.from('admin_tasks').update(change).eq('id', taskId);
  if (error) throw error;
}

/** Open items grouped by section, in the set order; done items newest first. Pure, for tests. */
export function splitTasks(tasks) {
  const open = tasks.filter((task) => !task.done_at);
  const groups = [...SECTIONS, ...new Set(open.map((task) => task.section).filter((name) => !SECTIONS.includes(name)))]
    .map((section) => ({ section, tasks: open.filter((task) => task.section === section) }))
    .filter((group) => group.tasks.length > 0);
  const done = tasks.filter((task) => task.done_at).sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at));
  return { groups, done, openCount: open.length };
}

function doneDate(iso) {
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short' }).format(new Date(iso));
}

/** The to-do list for the review page. */
export async function adminTodo(userId) {
  const node = el('section', { class: 'section todo', 'aria-label': 'To do before launch' });
  let tasks = [];

  function card(task) {
    const done = Boolean(task.done_at);
    const button = el('button', { type: 'button', class: done ? 'text-link' : 'button button--quiet button--small', text: done ? 'Undo' : 'Mark done' });
    const problem = el('p', { class: 'field__error', role: 'alert' });
    problem.hidden = true;
    button.addEventListener('click', () => whileBusy(button, 'Saving…', async () => {
      try {
        await setTaskDone(task.id, userId, !done);
        task.done_at = done ? null : new Date().toISOString();
        draw();
      } catch (error) {
        problem.textContent = friendlyAuthError(error);
        problem.hidden = false;
      }
    }));
    return el('li', { class: `todo__item${done ? ' todo__item--done' : ''}` }, [
      el('div', { class: 'todo__head' }, [
        el('span', { class: 'todo__title', text: task.title }),
        done ? el('span', { class: 'chip chip--good', text: `Done ${doneDate(task.done_at)}` }) : el('span', { class: 'todo__owner', text: task.owner }),
      ]),
      ...(!done && task.why ? [el('p', { class: 'event-row__meta', text: task.why })] : []),
      ...(!done && task.steps.length > 0 ? [el('ol', { class: 'planned__steps' }, task.steps.map((step) => el('li', { text: step })))] : []),
      button,
      problem,
    ]);
  }

  function draw() {
    const { groups, done, openCount } = splitTasks(tasks);
    node.replaceChildren(
      el('h2', { class: 'section__title', text: 'To do before launch' }),
      el('p', { class: 'event-row__meta', text: `${openCount} to do · ${done.length} done. Only Admins see this list.` }),
      ...groups.map((group) => el('div', { class: 'stack todo__group' }, [
        el('h3', { class: 'todo__section', text: group.section }),
        el('ul', { class: 'todo__list' }, group.tasks.map(card)),
      ])),
      ...(done.length > 0 ? [el('details', { class: 'todo__completed' }, [
        el('summary', { text: `Completed (${done.length})` }),
        el('ul', { class: 'todo__list' }, done.map(card)),
      ])] : []),
    );
  }

  try {
    tasks = await listTasks();
    draw();
  } catch (error) {
    node.replaceChildren(el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) }));
  }
  return node;
}
