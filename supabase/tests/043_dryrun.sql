do $dry$
declare n integer; ok boolean;
begin
  execute $ddl$
-- 043: a cell number on every account (4 Dec 2026). BUILT, NOT SWITCHED ON:
-- run this file when the feature goes live (Admin to-do item F2).
--
-- profiles.cell:      the number, as +27825550148. One number, one account
--                     (a unique index). Only its owner can read it (profiles
--                     are readable by their owner only) and nobody can write
--                     it directly: it changes only through the functions below.
-- cell_taken:         whether a number is already on an account (the sign-up
--                     form asks before creating the account).
-- set_my_cell:        an account without a number adds one.
-- change_my_cell:     an account with a number changes it, only within 10
--                     minutes of confirming a code sent to its email address
--                     (the sign-in token says how and when the person last
--                     proved who they are).
-- handle_new_user:    a new account's number comes from the sign-up form.

alter table public.profiles add column if not exists cell text;
alter table public.profiles drop constraint if exists cell_looks_right;
alter table public.profiles add constraint cell_looks_right check (cell is null or cell ~ '^\+[1-9][0-9]{7,14}$');
create unique index if not exists profiles_cell_once on public.profiles (cell) where cell is not null;

-- Whether a number is already used. Answers yes or no only.
create or replace function public.cell_taken(p_cell text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.cell = p_cell and p.id is distinct from auth.uid());
$$;
revoke all on function public.cell_taken(text) from public;
grant execute on function public.cell_taken(text) to anon, authenticated;

-- Whether the caller confirmed a code sent to their email in the last 10 minutes.
create or replace function public.code_confirmed_recently()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as proof
     where proof ->> 'method' = 'otp'
       and (proof ->> 'timestamp')::bigint > extract(epoch from now())::bigint - 600
  );
$$;
revoke all on function public.code_confirmed_recently() from public, anon;
grant execute on function public.code_confirmed_recently() to authenticated;

-- An account that has no number yet adds one.
create or replace function public.set_my_cell(p_cell text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_cell is null or p_cell !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'cell_invalid' using errcode = '22023'; end if;
  if exists (select 1 from public.profiles p where p.id = v_user and p.cell is not null) then
    raise exception 'cell_already_set' using errcode = '42501';
  end if;
  begin
    update public.profiles set cell = p_cell where id = v_user;
  exception when unique_violation then
    raise exception 'cell_taken' using errcode = '23505';
  end;
  return p_cell;
end;
$$;
revoke all on function public.set_my_cell(text) from public, anon;
grant execute on function public.set_my_cell(text) to authenticated;

-- An account changes its number: only just after confirming a code sent to its email.
create or replace function public.change_my_cell(p_cell text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not public.code_confirmed_recently() then raise exception 'code_needed' using errcode = '42501'; end if;
  if p_cell is null or p_cell !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'cell_invalid' using errcode = '22023'; end if;
  begin
    update public.profiles set cell = p_cell where id = v_user;
  exception when unique_violation then
    raise exception 'cell_taken' using errcode = '23505';
  end;
  return p_cell;
end;
$$;
revoke all on function public.change_my_cell(text) from public, anon;
grant execute on function public.change_my_cell(text) to authenticated;

-- A new account: its profile, now with the number from the sign-up form when
-- that number is well-formed and free (otherwise the profile asks for one later;
-- a clash must never stop an account from being created).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted_role text := new.raw_user_meta_data ->> 'role';
  wanted_cell text := new.raw_user_meta_data ->> 'cell';
begin
  if wanted_cell is not null and (wanted_cell !~ '^\+[1-9][0-9]{7,14}$' or exists (select 1 from public.profiles p where p.cell = wanted_cell)) then
    wanted_cell := null;
  end if;
  begin
    insert into public.profiles (id, full_name, role, cell)
    values (
      new.id,
      left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 80),
      case when wanted_role in ('goer', 'host', 'artist') then wanted_role else 'goer' end,
      wanted_cell
    )
    on conflict (id) do nothing;
  exception when unique_violation then
    -- Two sign-ups with the same number at the same moment: this one goes without.
    insert into public.profiles (id, full_name, role)
    values (
      new.id,
      left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 80),
      case when wanted_role in ('goer', 'host', 'artist') then wanted_role else 'goer' end
    )
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

$ddl$;
  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'cell';
  if n <> 1 then raise exception 'DRYRUN FAIL: no cell column'; end if;
  select count(*) into n from pg_indexes where schemaname = 'public' and indexname = 'profiles_cell_once' and indexdef ilike '%unique%';
  if n <> 1 then raise exception 'DRYRUN FAIL: a number could be on two accounts'; end if;
  if public.cell_taken('+27825550148') then raise exception 'DRYRUN FAIL: an unused number reads as taken'; end if;
  -- One number, one account: the second account is refused.
  select count(*) into n from public.profiles;
  if n >= 2 then
    update public.profiles set cell = '+27825550148' where id = (select id from public.profiles order by id limit 1);
    if not public.cell_taken('+27825550148') then raise exception 'DRYRUN FAIL: a used number reads as free'; end if;
    ok := false;
    begin
      update public.profiles set cell = '+27825550148' where id = (select id from public.profiles order by id offset 1 limit 1);
    exception when unique_violation then ok := true;
    end;
    if not ok then raise exception 'DRYRUN FAIL: two accounts took one number'; end if;
  end if;
  ok := false;
  begin
    update public.profiles set cell = '0825550148' where id = (select id from public.profiles order by id limit 1);
  exception when check_violation then ok := true;
  end;
  if not ok and n >= 1 then raise exception 'DRYRUN FAIL: a badly written number was kept'; end if;
  raise exception 'DRYRUN OK: 043 applies cleanly, one number per account, nothing kept (% accounts)', n;
end $dry$;
