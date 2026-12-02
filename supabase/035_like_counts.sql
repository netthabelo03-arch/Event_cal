-- How many likes songs have: for the artist (their own songs) and Admins only.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 034 first. Safe to run again.
--
-- Who liked a song stays private to the person who liked it (032). These give
-- numbers only, never names. Listeners see no counts.

-- Likes for the given songs that the caller made (an Admin: any songs).
create or replace function public.track_like_counts(p_track_ids uuid[])
returns table (track_id uuid, likes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, (select count(*) from public.track_likes l where l.track_id = t.id)
    from public.tracks t
   where t.id = any (p_track_ids)
     and (t.artist_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.track_like_counts(uuid[]) from public, anon;
grant execute on function public.track_like_counts(uuid[]) to authenticated;

-- For Admins: the most liked live songs.
create or replace function public.most_liked_tracks(p_limit integer default 20)
returns table (track_id uuid, title text, artist_name text, likes bigint, plays bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admins_only' using errcode = '42501'; end if;
  return query
    select t.id, t.title, t.artist_name, count(l.user_id), coalesce(t.play_count, 0)::bigint
      from public.tracks t
      join public.track_likes l on l.track_id = t.id
     where t.status = 'live'
     group by t.id
     order by count(l.user_id) desc, t.title
     limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;
revoke all on function public.most_liked_tracks(integer) from public, anon;
grant execute on function public.most_liked_tracks(integer) to authenticated;
