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

// Features built but switched off, kept for later. Each is on the Admin to-do
// list (034, review page) under "Planned features", with the steps to switch it on.
//
// Artists without a plusespot account confirm they are playing at an event
// through a private link (033, already in the database). Off: Hosts only invite
// artists who have music on plusespot. To switch on: see to-do item F1.
export const GUEST_ARTIST_LINKS = false;

// Cell numbers on accounts (043): asked for at sign-up, one per account, seen
// only by its owner, changed only with a code sent to the account's email.
// An email address and a cell number each belong to one account only, so
// nobody signs up twice with either. Needs script 043 in the database.
export const CELL_NUMBERS = true;

// The Feed and Music are switched off for now (owner's decision, 6 Dec 2026):
// no tabs, no menu links, and their addresses open Discover. Nothing is
// deleted. To switch one back on, set it to true (Admin to-do item F4).
export const FEED_ON = false;

// Saving tickets to the phone's wallet (13 Dec 2026). Each switches on once
// its accounts are set up and their secrets are in Supabase (Admin to-do F5):
// Google Wallet on Android, Apple Wallet on iPhones.
export const GOOGLE_WALLET_ON = false;
export const APPLE_WALLET_ON = false;
export const MUSIC_ON = false;
