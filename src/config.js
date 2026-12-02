// Where the app's accounts and data live (Supabase).
// The publishable key is meant to be public: it only reaches what the
// database's row-level security rules allow. Never put a secret key here.

export const SUPABASE_URL = 'https://tylodszndhehbiedlqjp.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable__Ekahk-Fi8yx2wZ7rcUrTQ_fXtCgqxs';

// Public half of the phone-notification key pair. Meant to be public.
// The private half lives only in Supabase (Edge Functions, Secrets).
// Make the pair with tools/notification-keys.html. Empty until that is done:
// the app then says phone notifications are not available yet.
export const VAPID_PUBLIC_KEY = 'BCz_jzuuAwpNNnH5Ej1PVcIjCjIo6lIJd22NXBCIr-6-79Bq-TOX6oMR6bMlEQkhfVLyBH7PZA1l3KAYlhc8DZ8';

// Features built but switched off, kept for later. Each is listed for Admins
// under "Planned features" on the review page (src/screens/review.js).
//
// Artists without a plusespot account confirm they are playing at an event
// through a private link (033, already in the database). Off: Hosts only invite
// artists who have music on plusespot. To switch on: set to true, update the
// Terms and Privacy wording (see PLANNED_FEATURES), and once email is set up,
// redeploy send-reminders so invite emails go out.
export const GUEST_ARTIST_LINKS = false;

export const PLANNED_FEATURES = [
  {
    title: 'Artists without a plusespot account confirm by link',
    status: 'Built, switched off',
    text: 'A Host types an artist\'s name (and email if they have one) under "Artist not on plusespot?" on their event, and sends the private link on WhatsApp or by email. The artist says yes or no with no account, and their name shows on the event once they say yes. The database part (033) is live; the screens are ready.',
    steps: [
      'Set GUEST_ARTIST_LINKS to true in src/config.js.',
      'Add to the Terms (Goers, Hosts and Artists) that artists without an account confirm through a private link, and to Privacy that an artist\'s email is used once to send the invite and then deleted.',
      'After email is set up, redeploy send-reminders so invite emails go out (until then the Host sends the link on WhatsApp).',
    ],
  },
];
