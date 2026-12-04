// What is waiting for an Admin: new events and songs, disputes, reports and
// Hosts' end time requests. Read once, then shown on the Admin overview
// ("Needs you now") and in the Review inbox.

import { listReviewQueue, listEndRequests } from '../events/api.js';
import { listTrackQueue } from '../music/api.js';
import { listOpenDisputes, isOverdue } from '../music/disputes.js';
import { listOpenReports } from '../reports/reports.js';
import { formatWhen } from '../events/rules.js';

/** Everything waiting. Before some database scripts were run a table may be missing: that part is empty. */
export async function loadQueue() {
  const [events, tracks, disputes, reports, extensions] = await Promise.all([
    listReviewQueue(),
    listTrackQueue().catch(() => []),
    listOpenDisputes().catch(() => []),
    listOpenReports().catch(() => []),
    listEndRequests().catch(() => []),
  ]);
  return { events, tracks, disputes, reports, extensions };
}

/** The filters in the inbox, in order. */
export const KINDS = [
  { id: 'event', name: 'Events' },
  { id: 'music', name: 'Music' },
  { id: 'dispute', name: 'Disputes' },
  { id: 'report', name: 'Reports' },
  { id: 'time', name: 'Time' },
];

function waited(iso, now) {
  const hours = Math.max(0, Math.floor((now - Date.parse(iso)) / 3600000));
  if (!Number.isFinite(hours)) return '';
  if (hours < 1) return 'waiting under an hour';
  if (hours < 48) return `waiting ${hours} h`;
  return `waiting ${Math.floor(hours / 24)} days`;
}

/**
 * One line per waiting item, most urgent first: disputes (overdue first),
 * reports, end time requests, then new events and songs, oldest first.
 * Pure, for tests.
 * @returns {{ key: string, kind: string, index: number, label: string, title: string, sub: string, urgent: boolean }[]}
 */
export function inboxEntries(queue, now = Date.now()) {
  const list = [];
  queue.disputes.forEach((dispute, index) => {
    const overdue = isOverdue(dispute, now);
    const track = dispute.tracks ?? {};
    list.push({
      key: `dispute-${dispute.id}`, kind: 'dispute', index, urgent: overdue,
      label: overdue ? 'Dispute · overdue' : 'Dispute',
      title: `${track.title ?? 'A track'} · ${track.artist_name || 'an artist'}`,
      sub: `${overdue ? 'Reply was due' : 'Reply by'} ${formatWhen(dispute.due_at)}`,
    });
  });
  list.sort((a, b) => Number(b.urgent) - Number(a.urgent));
  queue.reports.forEach((report, index) => list.push({
    key: `report-${report.kind}-${report.itemId ?? index}`, kind: 'report', index, urgent: false,
    label: `Report · ${report.count}`,
    title: report.title,
    sub: `${report.reasons.join(', ')} · first ${formatWhen(report.first)}`,
  }));
  queue.extensions.forEach((request, index) => list.push({
    key: `time-${request.id}`, kind: 'time', index, urgent: false,
    label: 'End time',
    title: request.events?.title ?? 'An event',
    sub: `Asks to end ${formatWhen(request.requested_ends_at)}`,
  }));
  queue.events.forEach((event, index) => list.push({
    key: `event-${event.id}`, kind: 'event', index, urgent: false,
    label: 'New event',
    title: event.title,
    sub: `${event.host_name || 'A host'} · ${waited(event.created_at, now)}`,
  }));
  queue.tracks.forEach((track, index) => list.push({
    key: `music-${track.id}`, kind: 'music', index, urgent: false,
    label: 'New song',
    title: `${track.title} · ${track.artist_name || 'an artist'}`,
    sub: waited(track.created_at, now),
  }));
  return list;
}

/** "R48,350" from cents. */
export function rand(cents) {
  return `R${Math.round((Number(cents) || 0) / 100).toLocaleString('en-US')}`;
}

/** "▲ 18% on the days before", "▼ 4%…", or '' when there is nothing to compare. */
export function changeLabel(now, before) {
  if (!before) return '';
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return 'Same as the days before';
  return `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% on the days before`;
}
