-- Event photos: up to 4 photos and/or a video, at least one of them.
-- Run this once in the Supabase dashboard: SQL Editor, paste, Run.
-- Run 001 to 037 first. Safe to run again; it does not delete data.
--
-- An event needs at least one photo or a video. The video becomes optional;
-- photos go in their own public bucket, in the Host's own folder, at most 4.
-- Goers swipe through the video and photos on the event page.
-- Photos count as posted media, so the nightly clean-up never removes the
-- photos of an event (only uploads never posted, as before).

begin;

-- Photos bucket: public, images only, at most 10 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "People upload photos to their own folder" on storage.objects;
create policy "People upload photos to their own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Every path starts with the owner's folder.
create or replace function public.paths_in_folder(p_paths text[], p_owner uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(p like p_owner::text || '/%'), true) from unnest(coalesce(p_paths, '{}')) as p;
$$;

alter table public.events add column if not exists photo_paths text[] not null default '{}';
alter table public.events alter column clip_path drop not null;
alter table public.events alter column clip_seconds drop not null;
alter table public.events drop constraint if exists at_most_four_photos;
alter table public.events add constraint at_most_four_photos check (cardinality(photo_paths) <= 4);
alter table public.events drop constraint if exists photos_in_own_folder;
alter table public.events add constraint photos_in_own_folder check (public.paths_in_folder(photo_paths, host_id));
alter table public.events drop constraint if exists has_photo_or_video;
alter table public.events add constraint has_photo_or_video check (clip_path is not null or cardinality(photo_paths) >= 1);

grant insert (photo_paths) on public.events to authenticated;

-- Photos are posted media too (025), for the nightly clean-up.
alter table public.media_ever_posted drop constraint if exists media_ever_posted_bucket_check;
alter table public.media_ever_posted add constraint media_ever_posted_bucket_check check (bucket in ('clips', 'audio', 'photos'));

create or replace function public.events_note_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p text;
begin
  perform public.note_media_posted('clips', new.clip_path);
  foreach p in array coalesce(new.photo_paths, '{}') loop
    perform public.note_media_posted('photos', p);
  end loop;
  if tg_op = 'UPDATE' then
    perform public.note_media_posted('clips', old.clip_path);
    foreach p in array coalesce(old.photo_paths, '{}') loop
      perform public.note_media_posted('photos', p);
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists events_note_media on public.events;
create trigger events_note_media after insert or update of clip_path, photo_paths on public.events
  for each row execute function public.events_note_media();

create or replace function public.unused_media(p_older_than interval default interval '2 days', p_limit integer default 200)
returns table (bucket text, name text, bytes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id::text, o.name::text, coalesce((o.metadata ->> 'size')::bigint, 0)
  from storage.objects o
  where o.bucket_id in ('clips', 'audio', 'photos')
    and o.created_at < now() - greatest(p_older_than, interval '1 day')
    and not exists (select 1 from public.media_ever_posted m where m.bucket = o.bucket_id and m.name = o.name)
    and not exists (select 1 from public.events e where o.bucket_id = 'clips' and e.clip_path = o.name)
    and not exists (select 1 from public.events e where o.bucket_id = 'photos' and o.name = any (e.photo_paths))
    and not exists (select 1 from public.tracks t where o.bucket_id = 'clips' and t.clip_path = o.name)
    and not exists (select 1 from public.tracks t where o.bucket_id = 'audio' and t.audio_path = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;
revoke all on function public.unused_media(interval, integer) from public, anon, authenticated;
grant execute on function public.unused_media(interval, integer) to service_role;

-- A Host sends a rejected event back with changes: now also its photos.
drop function if exists public.resubmit_event(uuid, text, text, timestamptz, text, text, integer, jsonb, text, numeric, timestamptz);
create or replace function public.resubmit_event(
  p_event_id uuid,
  p_title text,
  p_description text,
  p_starts_at timestamptz,
  p_venue text,
  p_category text,
  p_refund_days integer,
  p_tickets jsonb,
  p_clip_path text default null,
  p_clip_seconds numeric default null,
  p_ends_at timestamptz default null,
  p_photo_paths text[] default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  e public.events;
  item jsonb;
  n integer := 0;
  v_end timestamptz;
begin
  if caller is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event_id for update;
  if not found or e.host_id <> caller then raise exception 'not_your_event' using errcode = '42501'; end if;
  if e.status <> 'rejected' then raise exception 'not_rejected' using errcode = '22023'; end if;
  if p_starts_at is null or p_starts_at <= now() then raise exception 'start_in_past' using errcode = '22023'; end if;
  -- No end given: keep the same length as before, from the new start.
  v_end := coalesce(p_ends_at, p_starts_at + (e.ends_at - e.starts_at));
  if v_end <= p_starts_at then raise exception 'end_before_start' using errcode = '22023'; end if;
  if v_end > p_starts_at + interval '31 days' then raise exception 'too_long' using errcode = '22023'; end if;
  if (p_clip_path is null) <> (p_clip_seconds is null) then raise exception 'bad_clip' using errcode = '22023'; end if;
  if p_photo_paths is not null and cardinality(p_photo_paths) > 4 then raise exception 'too_many_photos' using errcode = '22023'; end if;
  if not public.paths_in_folder(p_photo_paths, caller) then raise exception 'bad_photo' using errcode = '22023'; end if;
  if p_refund_days is not null and (p_refund_days < 0 or p_refund_days > 60) then raise exception 'bad_refund_days' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_tickets, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_tickets, '[]'::jsonb)) > 10 then
    raise exception 'bad_tickets' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders o where o.event_id = e.id) then
    raise exception 'has_orders' using errcode = '22023';
  end if;

  update public.events set
    title = btrim(p_title),
    description = btrim(coalesce(p_description, '')),
    starts_at = p_starts_at,
    ends_at = v_end,
    venue = btrim(p_venue),
    category = p_category,
    refund_days = p_refund_days,
    clip_path = coalesce(p_clip_path, clip_path),
    clip_seconds = coalesce(p_clip_seconds, clip_seconds),
    photo_paths = coalesce(p_photo_paths, photo_paths),
    status = 'in_review',
    reviewed_at = null
  where id = e.id;

  delete from public.ticket_types where event_id = e.id;
  for item in select * from jsonb_array_elements(coalesce(p_tickets, '[]'::jsonb)) loop
    insert into public.ticket_types (event_id, name, price_cents, quantity, position)
    values (e.id, btrim(item ->> 'name'), (item ->> 'price_cents')::integer, (item ->> 'quantity')::integer, n);
    n := n + 1;
  end loop;
  return 'in_review';
end;
$$;
revoke all on function public.resubmit_event(uuid, text, text, timestamptz, text, text, integer, jsonb, text, numeric, timestamptz, text[]) from public, anon;
grant execute on function public.resubmit_event(uuid, text, text, timestamptz, text, text, integer, jsonb, text, numeric, timestamptz, text[]) to authenticated;

commit;
