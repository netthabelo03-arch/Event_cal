// Team follows on screen (041): the two team cards on a match page, the
// "My teams" box on My reminders, and the team picker.

import { askAboutAlerts } from '../alerts/ask.js';
import { myTeams, followTeam, unfollowTeam, teamsPlaying, teamKey, teamInitials, teamTone, followedTeams } from './teams.js';
import { askToSignIn } from '../gate.js';
import { friendlyAuthError } from '../auth/errors.js';
import { el, icon, whileBusy } from '../dom.js';

const TICK = '<path d="M20 6 9 17l-5-5"></path>';
const CROSS = '<path d="M18 6 6 18M6 6l12 12"></path>';

function badge(name, size = 44) {
  return el('span', { class: 'team-badge', style: `--team-tone:${teamTone(name)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.34)}px`, 'aria-hidden': 'true', text: teamInitials(name) });
}

function matchesLabel(n) {
  return `${n} ${n === 1 ? 'match' : 'matches'}`;
}

/**
 * The two teams on a sport match page, each with Follow team / Following.
 * onChange runs after a follow or unfollow, with the new follows.
 */
export async function teamCards(event, viewerId, onChange) {
  const teams = event.teams ?? [];
  if (teams.length === 0) return null;
  let follows = [];
  let playing = [];
  if (viewerId) {
    try { follows = await myTeams(viewerId); } catch { follows = []; }
  }
  try { playing = await teamsPlaying(); } catch { playing = []; }
  const count = (name) => Number(playing.find((team) => team.team_key === teamKey(name))?.matches) || 0;

  const cards = teams.map((name) => {
    const card = el('div', { class: 'team-card' });
    const button = el('button', { type: 'button', class: 'button button--small' });
    const meta = el('span', { class: 'team-card__meta' });
    const draw = () => {
      const on = follows.some((follow) => follow.team_key === teamKey(name));
      card.classList.toggle('team-card--on', on);
      button.className = on ? 'button button--quiet button--small team-card__button' : 'button button--primary button--small team-card__button';
      button.replaceChildren(...(on ? [icon(TICK, 14), 'Following'] : ['Follow team']));
      meta.textContent = on ? `Following · ${matchesLabel(count(name))}` : `${matchesLabel(count(name))} on plusespot`;
    };
    button.addEventListener('click', async () => {
      if (!viewerId) {
        askToSignIn('reminder', `#/event/${event.id}`);
        return;
      }
      const on = follows.some((follow) => follow.team_key === teamKey(name));
      await whileBusy(button, on ? 'Stopping…' : 'Following…', async () => {
        try {
          if (on) {
            await unfollowTeam(name);
            follows = follows.filter((follow) => follow.team_key !== teamKey(name));
          } else {
            await followTeam(name);
            follows = [...follows, { team_key: teamKey(name), team_name: name }];
            // The first time someone follows: ask before any alert is ever sent (047).
            askAboutAlerts(viewerId, name).catch(() => {});
          }
        } catch (error) {
          meta.textContent = friendlyAuthError(error);
        }
      });
      draw();
      onChange?.(follows);
    });
    card.append(badge(name), el('span', { class: 'team-card__text' }, [el('span', { class: 'team-card__name', text: name }), meta]), button);
    draw();
    return card;
  });
  return el('section', { class: 'teams', 'aria-label': 'Teams playing' }, [
    el('div', { class: 'teams__cards' }, cards),
    el('p', { class: 'event-row__meta', text: 'Follow a team and plusespot sets a reminder for every match they play, including ones posted later. Stop any time from My reminders.' }),
  ]);
}

/** "Because you follow Orlando Pirates", or null. */
export function becauseChip(event, follows) {
  const names = followedTeams(event, follows);
  if (names.length === 0) return null;
  return el('span', { class: 'chip chip--good team-chip' }, [badge(names[0], 16), `Because you follow ${names.join(' and ')}`]);
}

/**
 * The My teams box on My reminders: the teams followed as chips, and a picker
 * of teams playing on plusespot. onChange runs after a change.
 */
export async function myTeamsBox(userId, onChange) {
  let follows = [];
  let playing = [];
  try {
    [follows, playing] = await Promise.all([myTeams(userId), teamsPlaying().catch(() => [])]);
  } catch (error) {
    return el('p', { class: 'message message--error', role: 'alert', text: friendlyAuthError(error) });
  }
  const chips = el('div', { class: 'teams__chips' });
  const picker = el('div', { class: 'teams__picker' });
  const search = el('input', { type: 'search', class: 'input', placeholder: 'Search teams playing on plusespot', 'aria-label': 'Search teams' });
  const list = el('div', { class: 'teams__list' });
  const open = el('button', { type: 'button', class: 'button button--quiet button--small teams__add', 'aria-expanded': 'false', text: '+ Follow a team' });
  picker.hidden = true;
  const count = (key) => Number(playing.find((team) => team.team_key === key)?.matches) || 0;

  function drawChips() {
    chips.replaceChildren(...follows.map((follow) => {
      const remove = el('button', { type: 'button', class: 'teams__x', 'aria-label': `Stop following ${follow.team_name}` }, [icon(CROSS, 12)]);
      const chip = el('span', { class: 'teams__chip' }, [badge(follow.team_name, 28), el('span', { class: 'teams__chip-name', text: follow.team_name }), el('span', { class: 'teams__chip-count', text: matchesLabel(count(follow.team_key)) }), remove]);
      remove.addEventListener('click', () => whileBusy(remove, '…', async () => {
        try {
          await unfollowTeam(follow.team_name);
          follows = follows.filter((other) => other.team_key !== follow.team_key);
          drawChips();
          drawList();
          onChange?.(follows);
        } catch (error) {
          chip.append(el('span', { class: 'field__error', text: friendlyAuthError(error) }));
        }
      }));
      return chip;
    }), open);
  }
  function drawList() {
    const q = teamKey(search.value);
    const shown = playing.filter((team) => !follows.some((follow) => follow.team_key === team.team_key) && (!q || team.team_key.includes(q))).slice(0, 8);
    const typed = q.length >= 2 && !playing.some((team) => team.team_key === q) && !follows.some((follow) => follow.team_key === q);
    list.replaceChildren(
      ...shown.map((team) => row(team.team_name, `${matchesLabel(Number(team.matches))} coming up`)),
      ...(typed ? [row(search.value.trim(), 'No matches yet · we remind you when one is posted')] : []),
      ...(shown.length === 0 && !typed ? [el('p', { class: 'event-row__meta', text: playing.length === 0 ? 'No sport matches with teams on plusespot yet.' : 'No other teams match.' })] : []),
    );
  }
  function row(name, note) {
    const follow = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Follow' });
    const line = el('div', { class: 'teams__row' }, [badge(name, 32), el('span', { class: 'teams__row-text' }, [el('span', { class: 'teams__row-name', text: name }), el('span', { class: 'event-row__meta', text: note })]), follow]);
    follow.addEventListener('click', () => whileBusy(follow, 'Following…', async () => {
      try {
        await followTeam(name);
        follows = [...follows, { team_key: teamKey(name), team_name: name.trim().replace(/\s+/g, ' ') }];
        // Answered before the page is drawn again.
        await askAboutAlerts(userId, name.trim().replace(/\s+/g, ' ')).catch(() => {});
        search.value = '';
        drawChips();
        drawList();
        onChange?.(follows);
      } catch (error) {
        line.append(el('span', { class: 'field__error', text: friendlyAuthError(error) }));
      }
    }));
    return line;
  }
  open.addEventListener('click', () => {
    picker.hidden = !picker.hidden;
    open.setAttribute('aria-expanded', String(!picker.hidden));
    if (!picker.hidden) search.focus();
  });
  search.addEventListener('input', drawList);
  picker.append(search, list);
  drawChips();
  drawList();
  return el('section', { class: 'teams-box', 'aria-label': 'My teams' }, [
    el('div', { class: 'admin-card__head' }, [
      el('h2', { class: 'teams-box__title', text: 'My teams' }),
      el('span', { class: 'event-row__meta', text: 'Every match they play, reminded' }),
    ]),
    chips,
    picker,
    el('p', { class: 'event-row__meta', text: follows.length > 0 ? 'Stopping a follow keeps the reminders already set; remove those one by one below.' : 'Follow a team and every match it plays on plusespot lands in your reminders.' }),
  ]);
}
