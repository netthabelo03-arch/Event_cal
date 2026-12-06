-- 053: the Admin to-do item for the Feed and Music, switched off for now
-- (owner's decision, 6 Dec 2026). Run once in the Supabase dashboard. Safe to run again.
insert into public.admin_tasks (ref, section, title, why, owner, steps, sort, done_at) values
  ('F4', 'Planned features', 'Switch the Feed and Music back on (built, switched off for now)', 'Both were switched off on 6 Dec: no tabs, no menu links, and their addresses open Discover. Nothing was deleted: songs, artists and clips are still in the database, and the review queue still shows them.', 'Claude, then you', array['Set FEED_ON and MUSIC_ON to true in src/config.js (each can be switched on by itself)', 'Discover''s 70 headlines no longer mention music or the feed (replaced 6 Dec): add some back if wanted', 'Run the tests and the journeys, then merge', 'Check the Feed and Music tabs on a phone'], 215, null)
on conflict (ref) do nothing;
