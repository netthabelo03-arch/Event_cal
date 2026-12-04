-- Artists can also be Hosts.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 036 first. Safe to run again; it does not delete data.
--
-- An Artist chooses "Artist only" or "Artist and Host". Artist and Host is
-- kept as role 'host' with also_artist = true, so everything that already
-- checks for a Host (posting events, boosts and payouts in checkout) works
-- unchanged; posting music now also allows a Host who is also an artist.
-- Only a Host can have also_artist.

alter table public.profiles add column if not exists also_artist boolean not null default false;
alter table public.profiles drop constraint if exists also_artist_only_for_hosts;
alter table public.profiles add constraint also_artist_only_for_hosts check (not also_artist or role = 'host');

grant update (also_artist) on public.profiles to authenticated;

-- Posting music: an Artist, or a Host who is also an artist.
drop policy if exists "Artists can post tracks for review" on public.tracks;
create policy "Artists can post tracks for review"
  on public.tracks for insert
  to authenticated
  with check (
    (select auth.uid()) = artist_id
    and status = 'in_review'
    and exists (
      select 1 from public.profiles
      where profiles.id = (select auth.uid())
        and (profiles.role = 'artist' or (profiles.role = 'host' and profiles.also_artist))
    )
  );
