// Favourite teams (041): follow a team and get a reminder for every match it
// plays on plusespot, including matches posted later.

import { getClient } from '../auth/client.js';

export const MAX_TEAM_NAME = 40;

/** The same key the database uses: lower case, one space between words. */
export function teamKey(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Tidy a typed team name, or null when it is too short or too long. */
export function cleanTeam(name) {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  return clean.length >= 2 && clean.length <= MAX_TEAM_NAME ? clean : null;
}

/**
 * The two teams a host typed for a sport event: both or neither.
 * @returns {{ teams: string[] | null, error: string | null }}
 */
export function checkTeams(category, home, away) {
  if (category !== 'sport') return { teams: null, error: null };
  const a = String(home ?? '').trim();
  const b = String(away ?? '').trim();
  if (!a && !b) return { teams: null, error: null };
  if (!a || !b) return { teams: null, error: 'Name both teams, or leave both empty.' };
  const teams = [cleanTeam(a), cleanTeam(b)];
  if (teams.includes(null)) return { teams: null, error: `Each team name is 2 to ${MAX_TEAM_NAME} letters.` };
  if (teamKey(teams[0]) === teamKey(teams[1])) return { teams: null, error: 'The two teams must be different.' };
  return { teams, error: null };
}

/** "KC" for Kaizer Chiefs, "SB" for Springboks. */
export function teamInitials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/** A steady colour for a team, from its name. */
export function teamTone(name) {
  const tones = ['#f59e0b', '#e5e5e5', '#22c55e', '#38bdf8', '#facc15', '#f472b6', '#a78bfa', '#fb923c'];
  let hash = 0;
  for (const char of teamKey(name)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
}

/** Which of an event's teams this person follows. Pure. */
export function followedTeams(event, follows) {
  const keys = new Set((follows ?? []).map((follow) => follow.team_key));
  return (event?.teams ?? []).filter((team) => keys.has(teamKey(team)));
}

export async function myTeams(userId) {
  const client = await getClient();
  const { data, error } = await client.from('team_follows').select('team_key, team_name, created_at').eq('user_id', userId).order('created_at');
  if (error) throw error;
  return data;
}

/** Follow a team: returns how many coming matches got a reminder now. */
export async function followTeam(name) {
  const client = await getClient();
  const { data, error } = await client.rpc('follow_team', { p_name: name });
  if (error) throw error;
  return Number(data) || 0;
}

export async function unfollowTeam(name) {
  const client = await getClient();
  const { error } = await client.rpc('unfollow_team', { p_name: name });
  if (error) throw error;
}

/** Every team with a coming match: { team_key, team_name, matches }, most matches first. */
export async function teamsPlaying() {
  const client = await getClient();
  const { data, error } = await client.rpc('teams_playing');
  if (error) throw error;
  return data ?? [];
}
