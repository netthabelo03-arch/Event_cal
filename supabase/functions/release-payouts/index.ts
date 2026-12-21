// Edge Function: release-payouts.
// Called every 15 minutes by pg_cron (supabase/057_schedule_payouts.sql) with
// the project's secret key. Pays Hosts after their events (056):
//   1. plan_payouts() works out what is due for every ended event (Host
//      level, the Admin's 1-3 hours, holds, debts) and writes it down;
//   2. payouts sent earlier with no answer yet are checked with Paystack;
//   3. claim_payouts() takes the payouts that are ready, and each is sent with
//      a Paystack Transfer whose reference is the payout id, so Paystack never
//      sends the same payout twice. The answer is recorded with record_payout();
//      paystack-webhook records the final result.
// A payout whose answer is unclear stays "sending" and is checked again: it
// is never marked failed (and so sent again) unless Paystack said it failed.
//
// Secrets: PAYSTACK_SECRET_KEY (or PAYMENTS_MODE = demo: payouts are recorded
// as paid and no money moves).
// Turn "Verify JWT" OFF for this function, like send-reminders: pg_cron calls
// it with the secret key, which the function checks.
// In Paystack: Transfers must be switched on for the account, and OTP for
// transfers turned off (Settings, Preferences), or every transfer waits for a code.

import { withSupabase } from 'npm:@supabase/server@^1';
import { PAYSTACK_API, paymentMode, transferRequest, transferOutcome } from './paystack.js';

const env = (name) => Deno.env.get(name) ?? '';

async function paystack(path, init = {}) {
  const response = await fetch(`${PAYSTACK_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env('PAYSTACK_SECRET_KEY')}`, 'Content-Type': 'application/json' },
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok && body.status === true, httpStatus: response.status, message: String(body.message ?? ''), data: body.data };
}

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const db = ctx.supabaseAdmin;
    const mode = paymentMode(env);
    const result = { planned: 0, checked: 0, sent: 0, paid: 0, pending: 0, failed: 0, mode, problems: [] };
    if (mode === 'off') return Response.json({ ...result, note: 'payments not set up' });

    const { data: planned, error: planError } = await db.rpc('plan_payouts');
    if (planError) return Response.json({ ...result, error: planError.message }, { status: 500 });
    result.planned = planned ?? 0;

    // 2. Ask Paystack about payouts sent earlier that never got an answer.
    if (mode === 'paystack') {
      const { data: stale } = await db.rpc('stale_payouts');
      for (const row of stale ?? []) {
        const answer = await paystack(`/transfer/verify/${encodeURIComponent(row.payout_id)}`);
        result.checked += 1;
        if (answer.ok) {
          await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: transferOutcome(answer.data?.status), p_transfer_code: answer.data?.transfer_code ?? null, p_failure: answer.data?.reason ?? null });
        } else if (answer.httpStatus === 404) {
          // Paystack never made this transfer: safe to send again.
          await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: 'failed', p_transfer_code: null, p_failure: 'Paystack has no record of this transfer' });
        }
      }
    }

    // 3. Send what is ready.
    const { data: ready, error: claimError } = await db.rpc('claim_payouts', { p_need_bank: mode === 'paystack' });
    if (claimError) return Response.json({ ...result, error: claimError.message }, { status: 500 });
    for (const row of ready ?? []) {
      result.sent += 1;
      if (mode === 'demo') {
        await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: 'paid', p_transfer_code: 'DEMO', p_failure: null });
        result.paid += 1;
        continue;
      }
      let request;
      try {
        request = transferRequest(row);
      } catch (problem) {
        await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: 'failed', p_transfer_code: null, p_failure: `Not sent: ${problem.message}` });
        result.failed += 1;
        continue;
      }
      let answer;
      try {
        answer = await paystack('/transfer', { method: 'POST', body: JSON.stringify(request) });
      } catch (problem) {
        // No answer at all: it may or may not have gone. Leave it "sending"; step 2 checks it later.
        result.pending += 1;
        result.problems.push(String(problem?.message ?? problem).slice(0, 200));
        continue;
      }
      if (answer.ok) {
        const outcome = transferOutcome(answer.data?.status);
        await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: outcome, p_transfer_code: answer.data?.transfer_code ?? null, p_failure: answer.data?.reason ?? null });
        result[outcome] += 1;
      } else if (answer.httpStatus >= 400 && answer.httpStatus < 500) {
        // Paystack refused it (for example not enough balance): nothing was sent.
        await db.rpc('record_payout', { p_payout_id: row.payout_id, p_result: 'failed', p_transfer_code: null, p_failure: answer.message || `Paystack answered ${answer.httpStatus}` });
        result.failed += 1;
      } else {
        // A Paystack error on its side: unclear, so check later instead of resending.
        result.pending += 1;
        result.problems.push(`Paystack answered ${answer.httpStatus}`);
      }
    }
    return Response.json(result);
  }),
};
