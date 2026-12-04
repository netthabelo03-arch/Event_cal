import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { teamKey, cleanTeam, checkTeams, teamInitials, followedTeams } from '../src/reminders/teams.js';

test('team names: the key, tidy names, initials', () => {
  assert.equal(teamKey('  Orlando   Pirates '), 'orlando pirates');
  assert.equal(cleanTeam(' Kaizer  Chiefs '), 'Kaizer Chiefs');
  assert.equal(cleanTeam('x'), null);
  assert.equal(teamInitials('Kaizer Chiefs'), 'KC');
  assert.equal(teamInitials('Springboks'), 'SP');
  assert.equal(teamInitials('Mamelodi Sundowns FC'), 'MF');
});

test('a host names both teams or neither, and they must differ', () => {
  assert.deepEqual(checkTeams('sport', 'Kaizer Chiefs', 'Orlando Pirates'), { teams: ['Kaizer Chiefs', 'Orlando Pirates'], error: null });
  assert.deepEqual(checkTeams('sport', '', ''), { teams: null, error: null });
  assert.equal(checkTeams('sport', 'Chiefs', '').error, 'Name both teams, or leave both empty.');
  assert.equal(checkTeams('sport', 'Chiefs', 'chiefs').error, 'The two teams must be different.');
  assert.deepEqual(checkTeams('music', 'A', 'B'), { teams: null, error: null }, 'teams only on sport events');
});

test('which of a match\'s teams the person follows', () => {
  const follows = [{ team_key: 'orlando pirates', team_name: 'Orlando Pirates' }];
  assert.deepEqual(followedTeams({ teams: ['Kaizer Chiefs', 'Orlando  Pirates'] }, follows), ['Orlando  Pirates']);
  assert.deepEqual(followedTeams({ teams: null }, follows), []);
});

test('041: follows set reminders now and when a match goes live later', () => {
  const sql = readFileSync(new URL('../supabase/041_team_follows.sql', import.meta.url), 'utf8');
  assert.match(sql, /add constraint teams_ok check \(public\.teams_ok\(teams\) and \(teams is null or category = 'sport'\)\)/);
  assert.match(sql, /return public\.remind_team_matches\(caller, key\);/, 'following sets reminders for coming matches');
  assert.match(sql, /after insert or update of status, teams on public\.events\n\s+for each row execute function public\.remind_team_followers\(\);/, 'a match going live reminds followers');
  assert.match(sql, /delete from public\.team_follows where user_id = auth\.uid\(\) and team_key = public\.team_key\(p_name\);/, 'unfollow only removes the follow');
  assert.match(sql, /p_teams text\[\] default null\n\)/, 'resubmit takes the teams');
  assert.match(sql, /grant execute on function public\.teams_playing\(\) to anon, authenticated;/, 'the picker is public');
});

test('the screens use it', () => {
  const form = readFileSync(new URL('../src/screens/newevent.js', import.meta.url), 'utf8');
  assert.match(form, /const showTeams = \(\) => \{ teamsBox\.hidden = category !== 'sport'; \};/);
  assert.match(form, /values\.teams = teamCheck\.teams;/);
  const detail = readFileSync(new URL('../src/screens/detail.js', import.meta.url), 'utf8');
  assert.match(detail, /const teams = await teamCards\(event, viewerId, \(follows\) => reminder\.refresh\?\.\(follows\)\);/);
  const reminders = readFileSync(new URL('../src/screens/reminders.js', import.meta.url), 'utf8');
  assert.match(reminders, /await myTeamsBox\(userId/);
  const api = readFileSync(new URL('../src/events/api.js', import.meta.url), 'utf8');
  assert.match(api, /p_teams: form\.teams \?\? null,/);
});

test('the team fields are hidden unless the category is Sport', () => {
  const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.teams-field\[hidden\] \{ display: none; \}/, '.field sets display: flex, which would override the hidden attribute');
});
