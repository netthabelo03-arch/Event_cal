-- The Admin to-do list, on the review page.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 033 first. Safe to run again; it does not delete data, and it
-- does not undo ticks: existing items keep their state.
--
-- Everything still to do before launch (docs/launch-checklist.md) and the
-- features built but switched off. An Admin marks an item done: it turns
-- green and moves to Completed, with who and when. Undo puts it back.
-- Only Admins can see or change the list.

create table if not exists public.admin_tasks (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  section text not null,
  title text not null,
  why text not null default '',
  owner text not null default '',
  steps text[] not null default '{}',
  sort integer not null default 0,
  done_at timestamptz,
  done_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.admin_tasks enable row level security;

drop policy if exists "Admins see the to-do list" on public.admin_tasks;
create policy "Admins see the to-do list"
  on public.admin_tasks for select to authenticated
  using ((select public.is_admin()));

-- Marking done records who did it; undoing clears both.
drop policy if exists "Admins tick the to-do list" on public.admin_tasks;
create policy "Admins tick the to-do list"
  on public.admin_tasks for update to authenticated
  using ((select public.is_admin()))
  with check (
    (select public.is_admin())
    and ((done_at is null and done_by is null) or (done_at is not null and done_by = (select auth.uid())))
  );

revoke all on public.admin_tasks from anon, authenticated;
grant select on public.admin_tasks to authenticated;
grant update (done_at, done_by) on public.admin_tasks to authenticated;

insert into public.admin_tasks (ref, section, title, why, owner, steps, sort, done_at) values
  ('L1', 'Money', 'Add the live Paystack secret key', 'Without it no real payment can be taken.', 'You', array['Supabase, Edge Functions, Secrets: add PAYSTACK_SECRET_KEY with the live key.']::text[], 10, null),
  ('L2', 'Money', 'Delete the PAYMENTS_MODE secret', 'While it says demo and there is no Paystack key, anyone gets tickets and boosts without paying.', 'You', '{}'::text[], 20, null),
  ('L3', 'Money', 'Set the live Paystack webhook', 'Paystack must be able to tell the app a payment went through.', 'You', array['Turn "Verify JWT" off for paystack-webhook.', 'Set the webhook URL in Paystack (live).']::text[], 30, null),
  ('L4', 'Money', 'Refund policy and Host payouts', 'Built in Sprint 10 and changed to 50% / 25% / nothing in the last 7 days.', 'You, then Claude', '{}'::text[], 40, now()),
  ('L4a', 'Money', 'Decide who covers refunds after a Host has been paid', 'Paystack takes refunds from plusespot''s balance, not the Host''s. Option: pay Hosts after the event.', 'You', '{}'::text[], 50, null),
  ('L4b', 'Money', 'Terms: refund rules, 5% commission, booking fee', 'Buyers and Hosts must be told. Done 2 Dec, with free songs, line-ups, follows, likes and device storage.', 'Claude', '{}'::text[], 60, now()),
  ('L5', 'Money', 'Confirm the boost prices', 'Now R50, R120 and R250: placeholders.', 'You', '{}'::text[], 70, null),
  ('L5a', 'Money', 'Tell Hosts that sales stop at 90% of the tickets they offer', 'They may want to offer more tickets to sell the number they need.', 'You', '{}'::text[], 80, null),
  ('L6', 'Money', 'One real R5 purchase and one boost end to end, then refund them', 'Proves the live keys and the webhook.', 'You', '{}'::text[], 90, null),
  ('L7', 'Reminders', 'Fix D-006: Vault entry named secret_key', 'Phone reminders were not being sent.', 'You', '{}'::text[], 100, now()),
  ('L8', 'Reminders', 'Verify JWT off for send-reminders; 5-minute job answers 200', 'Same as D-006.', 'You, Claude checks', '{}'::text[], 110, now()),
  ('L9', 'Reminders', 'Set up an email sending domain and switch on email reminders', 'The email a day before is part of the product. Extension answers and (later) artist invites also use email.', 'You, then Claude', array['Choose the email service and the sending domain (needs the web address).', 'Add RESEND_API_KEY and EMAIL_FROM in Supabase secrets.']::text[], 120, null),
  ('L10', 'Legal', 'Lawyer review of the Terms and Privacy; fill in every [bracketed] detail', 'The wording in the app is a draft, not legal advice.', 'You', array['Company or owner name, contact email, email service, where data is stored, how long records are kept, age rule.']::text[], 130, null),
  ('L11', 'Legal', 'Register a POPIA Information Officer', 'Required for handling personal information in South Africa.', 'You', array['Decide who is the responsible party.']::text[], 140, null),
  ('L12', 'Legal', 'Add a contact email to the Terms and Privacy', 'People must be able to reach you about their data.', 'You, then Claude', '{}'::text[], 150, null),
  ('L13', 'Legal', 'Decide the minimum age', 'Both pages have a placeholder.', 'You', '{}'::text[], 160, null),
  ('L14', 'Testing', 'Run the test cases on real phones (Android and iPhone)', 'Sprints 4 to 11, and the 2 Dec music and sign-in changes.', 'You', array['docs/sprint-4-test-cases.md to docs/sprint-11-test-cases.md.']::text[], 170, null),
  ('L15', 'Testing', 'Close every defect in the defect log', 'To retest: D-007, D-008.', 'You, Claude', '{}'::text[], 180, null),
  ('L16', 'Testing', 'Test door scanning with a real camera at a real door, on weak signal', '', 'You', '{}'::text[], 190, null),
  ('L17', 'Accounts and safety', 'Choose the admins and add them to the admins table', 'They approve content and answer disputes within 24 hours.', 'You', '{}'::text[], 200, null),
  ('L18', 'Accounts and safety', 'Agree who watches the Review queue each day', 'A dispute promises an answer within 24 hours.', 'You', '{}'::text[], 210, null),
  ('L19', 'Accounts and safety', 'Leaked-password protection and sign-up limits', 'Protects accounts. Supabase, Authentication.', 'You', '{}'::text[], 220, null),
  ('L20', 'Accounts and safety', 'Replace or remove the sample events and music on Discover', 'They are placeholders until there are enough real ones.', 'Claude', '{}'::text[], 230, null),
  ('L21', 'Should do', 'A proper web address (domain)', 'Instead of the GitHub Pages address.', 'You', '{}'::text[], 240, null),
  ('L26', 'Should do', 'Update the demo deck', 'New name, logo and the features added since.', 'Claude', '{}'::text[], 250, null),
  ('S1', 'Should do', 'Pay for Supabase Pro', 'Decided 20 Nov. $25 a month for the first project and about $10 more for the second, or move one project to its own free organisation first.', 'You', '{}'::text[], 260, null),
  ('F1', 'Planned features', 'Switch on artist confirmation by link (built, switched off)', 'A Host creates a private link for an artist without a plusespot account and sends it on WhatsApp or by email. The artist says yes or no with no account. The database part (033) is live; the screens are ready.', 'Claude', array['Set GUEST_ARTIST_LINKS to true in src/config.js.', 'Add to the Terms that artists without an account confirm through a private link, and to Privacy that their email is used once to send the invite and then deleted.', 'After email is set up, redeploy send-reminders so invite emails go out.']::text[], 270, null),
  ('B23', 'Should do', 'Trending ranked by views and tickets sold', 'Sprint 11.', 'Claude', '{}'::text[], 280, now()),
  ('B24', 'Should do', 'Hosts edit a rejected event and send it back', 'Sprint 11.', 'Claude', '{}'::text[], 290, now()),
  ('B25', 'Should do', 'Tell the Artist when a dispute is answered', 'Sprint 11.', 'Claude', '{}'::text[], 300, now()),
  ('B27', 'Should do', 'Feed text in the clip''s colours', 'Sprint 11.', 'Claude', '{}'::text[], 310, now())
on conflict (ref) do nothing;
