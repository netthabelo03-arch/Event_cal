-- 048: an About for each artist, written (or approved) by the artist (5 Dec 2026).
--
-- profiles.about: up to 600 characters, shown on the artist's page and in the
-- About tab while their songs play. Profiles are private, so the public reads
-- it through artist_about(); only the artist can write it, through
-- save_my_about(); an Admin can take one down with admin_clear_about().
-- Nothing is ever written there without the artist pressing a button.

alter table public.profiles add column if not exists about text not null default '';
alter table public.profiles drop constraint if exists about_not_too_long;
alter table public.profiles add constraint about_not_too_long check (char_length(about) <= 600);

create or replace function public.artist_about(p_artist_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.about from public.profiles p where p.id = p_artist_id and (p.role = 'artist' or p.also_artist)), '');
$$;
revoke all on function public.artist_about(uuid) from public;
grant execute on function public.artist_about(uuid) to anon, authenticated;

create or replace function public.save_my_about(p_text text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  cleaned text := btrim(regexp_replace(coalesce(p_text, ''), '[ \t]+', ' ', 'g'));
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if char_length(cleaned) > 600 then raise exception 'about_too_long' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles p where p.id = caller and (p.role = 'artist' or p.also_artist)) then
    raise exception 'not_an_artist' using errcode = '42501';
  end if;
  update public.profiles set about = cleaned where id = caller;
  return cleaned;
end;
$$;
revoke all on function public.save_my_about(text) from public, anon;
grant execute on function public.save_my_about(text) to authenticated;

create or replace function public.admin_clear_about(p_artist_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admins_only' using errcode = '42501'; end if;
  update public.profiles set about = '' where id = p_artist_id;
end;
$$;
revoke all on function public.admin_clear_about(uuid) from public, anon;
grant execute on function public.admin_clear_about(uuid) to authenticated;
