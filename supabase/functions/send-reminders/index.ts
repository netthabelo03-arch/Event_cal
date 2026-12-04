// Edge Function: send-reminders.
// Called every 5 minutes by pg_cron (see supabase/005_schedule_reminders.sql)
// with the project's secret key. Sends the reminder email a day before each
// event, and the phone notification two hours before. It also tells people who
// set a reminder or hold a ticket when an event passes 50%, 75% and sold out,
// tells an Artist when their dispute is answered, and a Host when their
// extension request is answered (031). Once a day (about 03:00)
// it removes uploaded files that no event or track uses (024_unused_media.sql).
//
// Secrets to set under Edge Functions, Secrets:
//   RESEND_API_KEY     the email service's API key
//   EMAIL_FROM         for example: plusespot <reminders@yourdomain.co.za>
//   APP_URL            https://netthabelo03-arch.github.io/Event_cal/
//   VAPID_PUBLIC_KEY   phone notification public key (also in src/config.js)
//   VAPID_PRIVATE_KEY  phone notification private key (never in the app or repository)
//   VAPID_SUBJECT      mailto: and your email, for example mailto:you@yourdomain.co.za

import { withSupabase } from 'npm:@supabase/server@^1';
import webpush from 'npm:web-push@3.6.7';
import { newEventNotice, newEventEmail, salesAudience, forWatch } from './schedule.js';
import { dueKinds, emailContent, pushPayload, EMAIL_BEFORE_MS, eventSales, salesMilestone, salesNotice, salesEmail, disputeNotice, disputeEmail, extensionNotice, extensionEmail, guestInviteEmail, cleanupDue, removalBatches } from './schedule.js';

const env = (name) => Deno.env.get(name) ?? '';

async function sendEmail(to, content) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('EMAIL_FROM'), to: [to], subject: content.subject, text: content.text, html: content.html }),
  });
  if (!response.ok) throw new Error(`email service answered ${response.status}: ${await response.text()}`);
}

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const db = ctx.supabaseAdmin;
    const now = Date.now();
    const result = { emails: 0, pushes: 0, failures: [] };

    const pushReady = env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY') && env('VAPID_SUBJECT');
    if (pushReady) webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
    const emailReady = env('RESEND_API_KEY') && env('EMAIL_FROM');

    // Reminders for live events starting within the next 24 hours that still have something to send.
    const { data: rows, error } = await db
      .from('reminders')
      .select('user_id, event_id, email_sent_at, push_sent_at, events!inner(id, title, starts_at, venue, city, host_name, status)')
      .eq('events.status', 'live')
      .gt('events.starts_at', new Date(now).toISOString())
      .lte('events.starts_at', new Date(now + EMAIL_BEFORE_MS).toISOString())
      .or('email_sent_at.is.null,push_sent_at.is.null')
      .limit(500);
    if (error) return Response.json({ error: error.message }, { status: 500 });

    // People who switched a kind of message on or off (047). No row: only the reminders they asked for.
    const switchedOn = async (ids, column) => {
      if (ids.length === 0) return new Set();
      const { data } = await db.from('alert_settings').select('user_id').in('user_id', ids).eq(column, true);
      return new Set((data ?? []).map((item) => item.user_id));
    };
    const remindersOff = new Set();
    {
      const ids = [...new Set((rows ?? []).map((row) => row.user_id))];
      if (ids.length > 0) {
        const { data } = await db.from('alert_settings').select('user_id').in('user_id', ids).eq('reminders', false);
        for (const item of data ?? []) remindersOff.add(item.user_id);
      }
    }
    // One alert to one person, by phone notification and email. Counts what went out.
    const tell = async (userId, notice, email, label, ttl) => {
      let sent = 0;
      if (pushReady) {
        const { data: devices } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
        for (const device of devices ?? []) {
          try {
            await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(notice), { TTL: ttl });
            sent += 1;
          } catch (problem) {
            if (problem.statusCode === 404 || problem.statusCode === 410) await db.from('push_subscriptions').delete().eq('id', device.id);
            else result.failures.push(`${label} push: ${problem.statusCode ?? problem.message}`);
          }
        }
      }
      if (emailReady) {
        try {
          const { data: user } = await db.auth.admin.getUserById(userId);
          if (user?.user?.email) {
            await sendEmail(user.user.email, email);
            sent += 1;
          }
        } catch (problem) {
          result.failures.push(`${label} email: ${problem.message}`);
        }
      }
      return sent;
    };
    // At most one alert a day per person.
    const freeToday = async (userId) => {
      const { data, error: problem } = await db.rpc('claim_alert', { p_user_id: userId });
      return !problem && data === true;
    };

    for (const row of rows ?? []) {
      // Switched "the day before and 2 hours before" off: nothing is sent.
      if (remindersOff.has(row.user_id)) continue;
      const event = row.events;
      const due = dueKinds({ emailSentAt: row.email_sent_at, pushSentAt: row.push_sent_at }, Date.parse(event.starts_at), now);
      const match = (query) => query.eq('user_id', row.user_id).eq('event_id', row.event_id);

      if (due.email && emailReady) {
        // Claim the row first, so two runs at once cannot both send the email.
        const { data: claimed } = await match(db.from('reminders').update({ email_sent_at: new Date().toISOString() }))
          .is('email_sent_at', null).select('user_id');
        if (claimed?.length) {
          try {
            const { data: user } = await db.auth.admin.getUserById(row.user_id);
            if (!user?.user?.email) throw new Error('no email address');
            await sendEmail(user.user.email, emailContent(event, env('APP_URL')));
            result.emails += 1;
          } catch (problem) {
            // Hand it back, so the next run tries again.
            await match(db.from('reminders').update({ email_sent_at: null }));
            result.failures.push(`email ${row.event_id}: ${problem.message}`);
          }
        }
      }

      if (due.push && pushReady) {
        const { data: claimed } = await match(db.from('reminders').update({ push_sent_at: new Date().toISOString() }))
          .is('push_sent_at', null).select('user_id');
        if (claimed?.length) {
          const { data: devices } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', row.user_id);
          // For a ticket holder the notification (and a paired watch) offers "Show ticket".
          const { data: held } = await db.from('tickets').select('id').eq('event_id', row.event_id).eq('owner_id', row.user_id).limit(1);
          const payload = JSON.stringify(forWatch(pushPayload(event, env('APP_URL')), event.id, (held ?? []).length > 0, env('APP_URL')));
          for (const device of devices ?? []) {
            try {
              await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, { TTL: 3600 });
              result.pushes += 1;
            } catch (problem) {
              // The phone has turned notifications off or the app was removed: forget that device.
              if (problem.statusCode === 404 || problem.statusCode === 410) {
                await db.from('push_subscriptions').delete().eq('id', device.id);
              } else {
                result.failures.push(`push ${row.event_id}: ${problem.statusCode ?? problem.message}`);
              }
            }
          }
        }
      }
    }

    // Sales notices: upcoming live events that sell tickets and have passed a new milestone.
    result.salesNotices = 0;
    if (pushReady || emailReady) {
      const { data: events } = await db
        .from('events')
        .select('id, title, starts_at, venue, city, host_name, sales_notice_pct, ticket_types(quantity, sold)')
        .eq('status', 'live')
        // Tickets sell until the event ends, so alerts follow until then too (022).
        .gt('ends_at', new Date(now).toISOString())
        .lt('sales_notice_pct', 100)
        .limit(500);
      for (const event of events ?? []) {
        const milestone = salesMilestone(eventSales(event.ticket_types));
        if (milestone <= event.sales_notice_pct) continue;
        // Claim it first, so two runs at once cannot both send it.
        const { data: claimed } = await db.from('events').update({ sales_notice_pct: milestone })
          .eq('id', event.id).lt('sales_notice_pct', milestone).select('id');
        if (!claimed?.length) continue;

        const [{ data: reminded }, { data: holders }, { data: audience }] = await Promise.all([
          db.from('reminders').select('user_id').eq('event_id', event.id),
          db.from('tickets').select('owner_id').eq('event_id', event.id),
          db.rpc('alert_audience', { p_event_id: event.id }),
        ]);
        const everyone = [...(reminded ?? []).map((row) => row.user_id), ...(holders ?? []).map((row) => row.owner_id), ...(audience ?? []).map((row) => row.user_id)];
        // Only people who switched "Tickets selling" on (047), and at most one alert a day each.
        const allowed = await switchedOn([...new Set(everyone)], 'ticket_sales');
        const people = salesAudience((reminded ?? []).map((row) => row.user_id), (holders ?? []).map((row) => row.owner_id), (audience ?? []).map((row) => row.user_id), allowed);
        for (const { userId, holdsTicket } of people) {
          if (!(await freeToday(userId))) continue;
          result.salesNotices += await tell(userId, forWatch(salesNotice(event, milestone, holdsTicket, env('APP_URL')), event.id, holdsTicket, env('APP_URL')), salesEmail(event, milestone, holdsTicket, env('APP_URL')), `sales ${event.id}`, 6 * 3600);
        }
      }
    }

    // New events (047): an event approved since the last run is announced once, to the
    // people it concerns who switched "New events" on.
    result.newEventNotices = 0;
    if (pushReady || emailReady) {
      const { data: fresh } = await db
        .from('events')
        .select('id, title, starts_at, venue, city, host_name')
        .eq('status', 'live')
        .is('announced_at', null)
        .gt('starts_at', new Date(now).toISOString())
        .limit(50);
      for (const event of fresh ?? []) {
        // Claim it first, so two runs at once cannot both announce it.
        const { data: claimed } = await db.from('events').update({ announced_at: new Date().toISOString() })
          .eq('id', event.id).is('announced_at', null).select('id');
        if (!claimed?.length) continue;
        const { data: audience } = await db.rpc('alert_audience', { p_event_id: event.id });
        const allowed = await switchedOn((audience ?? []).map((row) => row.user_id), 'new_events');
        for (const person of audience ?? []) {
          if (!allowed.has(person.user_id) || !(await freeToday(person.user_id))) continue;
          result.newEventNotices += await tell(person.user_id, forWatch(newEventNotice(event, person.why, env('APP_URL')), event.id, false, env('APP_URL')), newEventEmail(event, person.why, env('APP_URL')), `new event ${event.id}`, 24 * 3600);
        }
      }
    }

    // Disputes answered by an admin: tell the Artist once (Sprint 11).
    result.disputeNotices = 0;
    if (pushReady || emailReady) {
      const { data: answered } = await db
        .from('track_disputes')
        .select('id, ref, outcome, admin_note, artist_id, tracks(title)')
        .eq('status', 'resolved')
        .is('artist_notified_at', null)
        .gt('resolved_at', new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString())
        .limit(200);
      for (const dispute of answered ?? []) {
        // Claim it first, so two runs at once cannot both send it.
        const { data: claimed } = await db.from('track_disputes').update({ artist_notified_at: new Date().toISOString() })
          .eq('id', dispute.id).is('artist_notified_at', null).select('id');
        if (!claimed?.length) continue;
        const details = { ...dispute, track_title: dispute.tracks?.title ?? '' };
        if (pushReady) {
          const { data: devices } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', dispute.artist_id);
          const payload = JSON.stringify(disputeNotice(details, env('APP_URL')));
          for (const device of devices ?? []) {
            try {
              await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, { TTL: 24 * 3600 });
              result.disputeNotices += 1;
            } catch (problem) {
              if (problem.statusCode === 404 || problem.statusCode === 410) {
                await db.from('push_subscriptions').delete().eq('id', device.id);
              } else {
                result.failures.push(`dispute push ${dispute.ref}: ${problem.statusCode ?? problem.message}`);
              }
            }
          }
        }
        if (emailReady) {
          try {
            const { data: user } = await db.auth.admin.getUserById(dispute.artist_id);
            if (user?.user?.email) {
              await sendEmail(user.user.email, disputeEmail(details, env('APP_URL')));
              result.disputeNotices += 1;
            }
          } catch (problem) {
            result.failures.push(`dispute email ${dispute.ref}: ${problem.message}`);
          }
        }
      }
    }

    // Extension requests answered by an admin: tell the Host once (031).
    result.extensionNotices = 0;
    if (pushReady || emailReady) {
      const { data: answered } = await db
        .from('event_end_requests')
        .select('id, status, requested_ends_at, decision_note, host_id, events(title)')
        .neq('status', 'pending')
        .is('host_notified_at', null)
        .gt('decided_at', new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString())
        .limit(200);
      for (const request of answered ?? []) {
        // Claim it first, so two runs at once cannot both send it.
        const { data: claimed } = await db.from('event_end_requests').update({ host_notified_at: new Date().toISOString() })
          .eq('id', request.id).is('host_notified_at', null).select('id');
        if (!claimed?.length) continue;
        const details = { ...request, event_title: request.events?.title ?? '' };
        if (pushReady) {
          const { data: devices } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', request.host_id);
          const payload = JSON.stringify(extensionNotice(details, env('APP_URL')));
          for (const device of devices ?? []) {
            try {
              await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, { TTL: 24 * 3600 });
              result.extensionNotices += 1;
            } catch (problem) {
              if (problem.statusCode === 404 || problem.statusCode === 410) {
                await db.from('push_subscriptions').delete().eq('id', device.id);
              } else {
                result.failures.push(`extension push ${request.id}: ${problem.statusCode ?? problem.message}`);
              }
            }
          }
        }
        if (emailReady) {
          try {
            const { data: user } = await db.auth.admin.getUserById(request.host_id);
            if (user?.user?.email) {
              await sendEmail(user.user.email, extensionEmail(details, env('APP_URL')));
              result.extensionNotices += 1;
            }
          } catch (problem) {
            result.failures.push(`extension email ${request.id}: ${problem.message}`);
          }
        }
      }
    }

    // Invite links for artists without an account, to the email the Host gave (033).
    // Waits until email is set up; the link stays valid until the event ends.
    result.guestInvites = 0;
    if (emailReady) {
      const { data: waiting } = await db
        .from('event_guest_artists')
        .select('id, email, pending_token, events(title, host_id, ends_at, starts_at, cancelled_at)')
        .not('pending_token', 'is', null)
        .limit(100);
      for (const invite of waiting ?? []) {
        const event = invite.events;
        // Claim it and clear the link and address in one step, so it is sent once.
        const { data: claimed } = await db.from('event_guest_artists')
          .update({ pending_token: null, email: null, emailed_at: new Date().toISOString() })
          .eq('id', invite.id).not('pending_token', 'is', null).select('id');
        if (!claimed?.length || !event || event.cancelled_at || Date.parse(event.ends_at ?? event.starts_at) <= now) continue;
        try {
          const { data: host } = await db.from('profiles').select('full_name').eq('id', event.host_id).maybeSingle();
          await sendEmail(invite.email, guestInviteEmail({ token: invite.pending_token, event_title: event.title, host_name: host?.full_name ?? '' }, env('APP_URL')));
          result.guestInvites += 1;
        } catch (problem) {
          result.failures.push(`guest invite ${invite.id}: ${problem.message}`);
        }
      }
    }

    // Once a day: remove uploads nothing uses (older than 2 days).
    if (cleanupDue(now)) {
      result.filesRemoved = 0;
      const { data: unused, error } = await db.rpc('unused_media', { p_older_than: '2 days', p_limit: 200 });
      if (error) {
        result.failures.push(`unused files: ${error.message}`);
      } else {
        for (const batch of removalBatches(unused)) {
          const { data: removed, error: removeError } = await db.storage.from(batch.bucket).remove(batch.names);
          if (removeError) result.failures.push(`remove ${batch.bucket}: ${removeError.message}`);
          else result.filesRemoved += removed?.length ?? 0;
        }
      }
    }

    return Response.json(result);
  }),
};
